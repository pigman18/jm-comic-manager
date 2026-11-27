'use strict'

const fs = require('node:fs');
const path = require('node:path');
const {appDataDir} = require('../util/app');
const {mkdirSyncIfNotExists} = require('../util/file');
const {buildDefaults, FIELDS, normalizeHost} = require('./config-schema');
const {encryptConfig, decryptConfig, SENSITIVE_KEYS, isEncrypted} = require('./security/secret-codec');

const CHANGE = 'handleChangeConfig';

// 默认配置由 config-schema.js 单一来源生成，避免字段在两处各写一套
let defaultConfig = buildDefaults(path.join(appDataDir(), 'data'));

/** 配置结构版本：用于识别需要迁移的旧 config.json */
const CONFIG_SCHEMA_VERSION = 3;

/** 已经从配置中移除的字段（升级时直接删掉，避免残留旧值误导） */
const REMOVED_KEYS = ['cdnHosts'];

/**
 * 把磁盘上的原始配置规范化：
 * 1、以 schema 默认值打底，保证新增字段有值
 * 2、保留用户已有的未知字段（不丢数据）
 * 3、dataDir 为空时回落到默认目录
 */
function normalizeConfig(raw, defaults) {
  const out = {...defaults};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      out[k] = v;
    }
  }
  if (!out.dataDir) out.dataDir = defaults.dataDir;
  return out;
}

/**
 * 旧配置迁移。
 *
 * 背景：1.0.2 之前没有 setupCompleted 字段，首启引导是新加的。
 * 若直接按"缺 setupCompleted 就走引导"判断，老用户升级后会被强制重走一遍。
 *
 * 规则：
 * - config.json 不存在            → 全新用户，setupCompleted = false（走引导）
 * - 存在且无 setupCompleted 字段  → 老用户，视为已完成引导（setupCompleted = true）
 * - 存在且已有 setupCompleted     → 保持不变
 *
 * @return {{config: object, changed: boolean}}
 */
function migrateConfig(raw, defaults) {
  const existed = raw && typeof raw === 'object' && !Array.isArray(raw);
  const config = normalizeConfig(raw, defaults);
  let changed = false;

  if (!existed) {
    // 全新用户：确保走首启引导
    if (config.setupCompleted !== false) {
      config.setupCompleted = false;
      changed = true;
    }
  } else if (raw.setupCompleted === undefined) {
    // 老版本配置：视为已完成引导，避免升级后被打断
    config.setupCompleted = true;
    changed = true;
  }

  // 补齐 schema 中缺失的字段（新增字段上线时）
  for (const f of FIELDS) {
    if (!(f.key in config)) {
      config[f.key] = Array.isArray(f.default) ? [...f.default] : f.default;
      changed = true;
    }
  }

  // 数组型字段归一化：历史配置里可能被写成 null 或字符串，
  // 直接透传会让前端拿到 null，再一保存就变成空数组，把域名列表清空
  for (const f of FIELDS) {
    if (f.type !== 'string[]') continue;
    let v = config[f.key];
    if (!Array.isArray(v)) {
      v = typeof v === 'string'
        ? v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)
        : (Array.isArray(f.default) ? [...f.default] : []);
      changed = true;
    }
    // 域名型列表统一补协议、去尾斜杠，保证与 apiHost 比较时不出偏差
    if (f.hosts) {
      const normalized = v.map(normalizeHost).filter(Boolean);
      if (normalized.join('\n') !== v.join('\n')) {
        v = normalized;
        changed = true;
      }
    }
    config[f.key] = v;
  }

  // 旧默认值 → 新默认值
  // 只在「值完全等于旧默认集合」时替换：说明用户从没改过这两项。
  // 用户自己填过的（哪怕只多一个域名）一律不动。
  for (const f of FIELDS) {
    if (!Array.isArray(f.legacyDefaults) || f.legacyDefaults.length === 0) continue;
    const cur = config[f.key];
    if (!Array.isArray(cur)) continue;
    // 上面的归一化会把 https://x/ 变成 https://x，旧默认值也要同样归一化后再比
    const norm = (arr) => (f.hosts ? arr.map(normalizeHost).filter(Boolean) : arr);
    const curKey = norm(cur).join('\n');
    const isLegacy = f.legacyDefaults.some((arr) => Array.isArray(arr) && norm(arr).join('\n') === curKey);
    if (!isLegacy) continue;
    const next = Array.isArray(f.default) ? [...f.default] : [];
    if (next.join('\n') === curKey) continue;
    config[f.key] = next;
    changed = true;
  }

  // 移除已废弃字段（如 CDN 域名并入 API 域名）
  for (const k of REMOVED_KEYS) {
    if (k in config) {
      delete config[k];
      changed = true;
    }
  }

  // 生效的 API 域名必须是候选列表里的一个：
  // 为空、或指向已删除的域名时回落到列表第一个
  const apiCandidates = Array.isArray(config.apiHosts) ? config.apiHosts : [];
  const activeApiHost = normalizeHost(config.apiHost);
  if (!activeApiHost || !apiCandidates.includes(activeApiHost)) {
    config.apiHost = apiCandidates[0] || '';
    changed = true;
  }

  // 记录结构版本，便于后续迁移判断
  if (config.configSchemaVersion !== CONFIG_SCHEMA_VERSION) {
    config.configSchemaVersion = CONFIG_SCHEMA_VERSION;
    changed = true;
  }

  return {config, changed};
}

/**
 * JM 模块用户配置（磁盘上的 config.json）
 * manifest.json 为模块应用配置（随包发布）；config.json 为用户配置
 * @param manifest {object}         JM 模块应用配置
 * @param ctx      {*|null}         上下文对象
 * @return {{get: function(): object, setValue: function(string, *): void, trigger: function(object): void}}
 */
function createConfig(manifest, ctx) {
  let configFile = path.join(appDataDir(), 'config.json');

  if (typeof ctx?.event?.on === 'function') {
    ctx.event.on(CHANGE, trigger);
  }

  /**
   * 读取磁盘配置，区分四种状态。
   *
   * 关键：以前用 try/catch 直接返回 null，把「文件不存在」和「文件读不出来」混为一谈，
   * 导致 config.json 一旦损坏 / 被占用 / 写了一半，就会被当成全新用户，
   * 用全量默认值覆盖原文件（用户配置瞬间丢失）。
   *
   *   missing    文件不存在       → 全新用户，可以写默认值
   *   ok         正常解析         → 按结构迁移决定是否回写
   *   invalid    存在但不是合法 JSON 对象 → 绝不覆盖
   *   unreadable 存在但读不了（权限 / 被占用）→ 绝不覆盖
   */
  function readRaw() {
    let text = '';
    try {
      text = fs.readFileSync(configFile, 'UTF-8');
    } catch (e) {
      if (e && e.code === 'ENOENT') return {state: 'missing', raw: null, text: '', error: null};
      return {state: 'unreadable', raw: null, text: '', error: e};
    }
    try {
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return {state: 'invalid', raw: null, text, error: new Error('配置内容不是 JSON 对象')};
      }
      return {state: 'ok', raw, text};
    } catch (e) {
      return {state: 'invalid', raw: null, text, error: e};
    }
  }

  /** 落盘：敏感字段（password/token/cookie）加密后再写 */
  function persist(config) {
    try { fs.mkdirSync(path.dirname(configFile), { recursive: true }); } catch {}
    let toWrite = config;
    try {
      toWrite = encryptConfig(config);
    } catch { /* 加密不可用时降级为明文 */ }
    // 解密失败的敏感字段（无 codec / 换机器）：保留磁盘上的原密文，
    // 绝不用空值覆盖，否则会静默清空用户的密码与 Token
    for (const k of Object.keys(undecryptable)) {
      if (toWrite[k] == null || toWrite[k] === '') toWrite[k] = undecryptable[k];
    }
    const json = JSON.stringify(toWrite, null, 2);
    // 原子写：先写临时文件再 rename，避免进程中断留下半截 JSON
    // （半截 JSON 会让下次启动解析失败，进而被默认值覆盖）
    const tmpFile = `${configFile}.tmp`;
    try {
      fs.writeFileSync(tmpFile, json);
      fs.renameSync(tmpFile, configFile);
    } catch {
      try { fs.writeFileSync(configFile, json); } catch {}
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  }

  /**
   * 解密失败（有密文但解不开）的敏感字段 → 原密文。
   * CLI / 直接跑 core 时没有注入 codec，解密会返回空串；
   * 若不特殊处理，任何一次落盘都会把密码写成空。
   */
  let undecryptable = {};

  /** 配置损坏时把原文件另存一份，便于人工找回；原文件保持不动 */
  function backupBrokenConfig(state, text, error) {
    const dir = path.dirname(configFile);
    const reason = (error && error.message) || state;
    const content = state === 'invalid' && text ? text : null;
    // 内容没变就不要每次启动都生成一份新备份
    if (content != null) {
      try {
        for (const f of fs.readdirSync(dir)) {
          if (!f.includes('.broken-')) continue;
          try {
            if (fs.readFileSync(path.join(dir, f), 'UTF-8') === content) return;
          } catch { /* 单个备份读不了就跳过 */ }
        }
      } catch { /* 目录读不了就继续走备份流程 */ }
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const bak = `${configFile}.broken-${stamp}`;
    try {
      if (content != null) fs.writeFileSync(bak, content);
      else fs.copyFileSync(configFile, bak);
      console.error(`[config] 读取 ${configFile} 失败（${reason}），原文件已备份到 ${bak}`);
      console.error('[config] 本次以默认配置在内存中运行，不会写盘覆盖原文件；请检查原文件或从备份恢复');
    } catch (e) {
      console.error(`[config] 读取 ${configFile} 失败且备份失败：`, e);
    }
  }

  function get() {
    const {state, raw, text, error} = readRaw();
    // 先解密敏感字段，再做结构迁移（迁移逻辑只处理结构，不关心值是否加密）
    let decoded = raw;
    undecryptable = {};
    if (raw) {
      try { decoded = decryptConfig(raw); } catch { decoded = raw; }
      for (const k of SENSITIVE_KEYS) {
        // 空串从不加密，所以「密文解出来是空」= 解密失败
        if (isEncrypted(raw[k]) && !decoded[k]) undecryptable[k] = raw[k];
      }
    }
    const {config, changed} = migrateConfig(decoded, defaultConfig);
    if (state === 'missing') {
      // 全新用户：写入默认配置
      persist(config);
    } else if (state === 'ok' && changed) {
      // 结构迁移：补齐新字段 / 记录版本号
      persist(config);
    } else if (state === 'invalid' || state === 'unreadable') {
      // 读不出来 ≠ 没有配置：只备份，不写盘
      backupBrokenConfig(state, text, error);
    }
    return {...config};
  }

  let _config = get();
  const out = {..._config};
  mkdirSyncIfNotExists(`${_config.dataDir}/comic`);
  mkdirSyncIfNotExists(`${_config.dataDir}/file`);
  mkdirSyncIfNotExists(`${_config.dataDir}/info`);

  function trigger(bundle) {
    if (!bundle || bundle.id !== manifest.id) return;
    _config = get();
    for (const k of Object.keys(out)) {
      if (k === 'get' || k === 'setValue' || k === 'trigger' || k === 'close') continue;
      delete out[k];
    }
    Object.assign(out, _config);
  }

  function setValue(key, value) {
    _config[key] = value;
    out[key] = value;
    persist(_config);
  }

  function close() {
    if (typeof ctx?.event?.off === 'function') {
      ctx.event.off(CHANGE, trigger);
    }
  }

  out.get = get;
  out.setValue = setValue;
  out.trigger = trigger;
  out.close = close;
  return out;
}

module.exports = {
  createConfig,
  // 导出内部函数便于测试
  normalizeConfig,
  migrateConfig,
  CONFIG_SCHEMA_VERSION,
};
