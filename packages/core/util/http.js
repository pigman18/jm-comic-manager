const axios = require('axios');
const fs = require('node:fs');
const path = require('node:path');
const {touchFileSync, renameSync} = require('./file');
let {logStart, logRunning, logDone, logError, logProgress, logDoneProgress} = require('./log');

/**
 * 拉取全部分页数据
 * @param fn
 * @param startPage 开始页码
 */
async function fetchAllPageData(fn, startPage = 1) {
    let result = [];
    // 1、查询首页
    let pageInfo1 = await fn(startPage);
    result.push(...(pageInfo1.list || []));
    // 2、加载剩余页码
    let nextStartPage = startPage + 1;
    let endPage = pageInfo1.pages;
    let pages = Array.from({length: endPage - nextStartPage + 1}, (_, i) => nextStartPage + i);
    // 3、处理剩余分页
    for (let page of pages) {
        let pageInfo = await fn(page);
        result.push(...(pageInfo.list || []));
    }
    return result;
}

/**
 * 转换拼接链接
 * @param params
 * @return {string}
 */
function toQueryString(params) {
    if (!params || typeof params !== 'object') return '';
    return Object.entries(params)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) =>
            `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`
        )
        .join('&');
}

/**
 * 当前生效的 API 域名
 * apiHost 优先；为空时回落到候选列表第一个
 * @param config {object}
 * @return {string} 不含尾部斜杠
 */
function activeApiHost(config = {}) {
    const active = String(config.apiHost || '').trim().replace(/\/+$/, '');
    if (active) return active;
    const list = Array.isArray(config.apiHosts) ? config.apiHosts : [];
    return list.length > 0 ? String(list[0] || '').trim().replace(/\/+$/, '') : '';
}

/**
 * 把主站链接换成当前 API 域名的链接
 * @param url {string}         原始链接
 * @param originHost {string}  主站域名（config.host）
 * @param targetHost {string}  当前 API 域名（config.apiHost）
 * @return {string}
 */
function replaceOriginHost(url, originHost, targetHost) {
    if (!url) {
        return url;
    }
    if (!originHost || !targetHost) {
        return url;
    }
    if (!url.startsWith(originHost)) {
        return url;
    }
    return url.split(originHost).join(String(targetHost).replace(/\/+$/, ''));
}

/**
 * 获取普通响应流的内容
 * @param {*} response
 * @returns {Promise<string>}
 */
async function getAxiosResponseText(response) {
    const chunks = [];
    for await (const chunk of response.data) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf-8');
}

/**
 * 给 response.stream 增加“假死检测”
 * @param {AxiosResponse} response
 * @param {number} timeoutMs 最大静默时间（ms）
 * @returns {AxiosResponse}
 */
function guardStream(response, timeoutMs = 30_000) {
    const stream = response.data;
    if (!stream || typeof stream.on !== 'function') {
        return response;
    }

    const controller = new AbortController();
    let lastTick = Date.now();

    const timer = setInterval(() => {
        if (Date.now() - lastTick > timeoutMs) {
            clearInterval(timer);
            controller.abort();
            stream.destroy(new Error('stream stalled'));
        }
    }, 5000);

    stream.on('data', () => {
        lastTick = Date.now();
    });

    stream.on('end', () => {
        clearInterval(timer);
    });

    stream.on('error', () => {
        clearInterval(timer);
    });

    // ✅ 只挂 signal，不碰 request
    if (response.request && typeof response.request.abort === 'function') {
        response.request.abort = () => controller.abort();
    }

    return response;
}

/**
 * 获取响应流
 * @param response
 * @param options
 * @return {Promise<*>}
 */
async function getResponseStream(response, options = {}) {
    const {
        onProgress,
        withLog = false,
        filename,
    } = options;

    const name = filename || 'unknown';
    withLog && logStart(`${name} 下载`);

    const totalLenRaw = response.headers['content-length'];
    const totalLength = totalLenRaw ? parseInt(String(totalLenRaw), 10) : 0;
    let downloadedLength = 0;

    const stream = response.data;

    // ✅ 关键：用 Promise 包裹 stream 生命周期
    const done = new Promise((resolve, reject) => {
        stream.on('data', chunk => {
            downloadedLength += chunk.length;
            withLog && logProgress(`${name} 下载`, downloadedLength, totalLenRaw);
            onProgress?.({
                complete: downloadedLength,
                total: totalLength
            });
        });

        stream.on('end', () => {
            withLog && logDoneProgress(`${name} 下载`);
            onProgress?.({
                complete: downloadedLength,
                total: totalLength || downloadedLength
            });
            resolve();
        });

        stream.on('error', err => {
            withLog && logError(`${name} 下载`, err);
            reject(err);
        });
    });

    // ✅ 返回 stream，但函数本身会等完成
    stream.done = done;
    return stream;
}

/**
 * 保存响应流
 * @param {*} response
 * @param {string} dataPath
 * @param {string} bakDataPath
 * @param onProgress
 */
async function saveAxiosResponse(response, dataPath, bakDataPath = dataPath + ".bak", onProgress = (complete, total) => {}) {
    touchFileSync(bakDataPath);
    let fileName = path.basename(dataPath);
    const totalLenRaw = response.headers['content-length'];
    const totalLength = totalLenRaw ? parseInt(String(totalLenRaw), 10) : 0;
    let downloadedLength = 0;
    const writer = fs.createWriteStream(bakDataPath);
    response.data.on('data', chunk => {
        downloadedLength += chunk.length;
        if (onProgress) onProgress({complete: downloadedLength, total: totalLength});
    });
    response.data.pipe(writer);
    await new Promise((resolve, reject) => {
        writer.on('finish', () => {
            if (fs.existsSync(bakDataPath)) {
                try {
                    fs.renameSync(bakDataPath, dataPath);
                } catch (e) {
                    fs.rmSync(bakDataPath);
                    reject(e);
                }
            }
            if (onProgress) {
                try {
                    const st = require('node:fs').statSync(dataPath);
                    onProgress({complete: st.size, total: st.size});
                } catch {
                    onProgress({
                        complete: downloadedLength,
                        total: totalLength || downloadedLength,
                    });
                }
            }
            resolve();
        });
        writer.on('error', (err) => {
            fs.rmSync(bakDataPath);
            reject(err);
        });
    });
}

/**
 * 链接转保存路径
 * @param url                   链接
 * @param dir                   基础路径
 * @param withIncludeHost       是否包含域名
 * @return {string}
 */
function url2DataPath(url, dir = "/data", withIncludeHost = true) {
    if (url.indexOf('?') !== -1) {
        url = url.split('?')[0];
    }
    if (!withIncludeHost) {
        return `${dir}/${url.replace(/^https?:\/\/[^/]+/, '')}`;
    }
    let filePath = url.split('https://').join('')
        .split('http://').join('/');
    if (filePath.indexOf(':') !== -1) {
        filePath = filePath.split(":").join('--');
    }
    return `${dir}/${filePath}`;
}

/**
 * 获取文件名适合的mime
 * @param file
 * @return {string}
 */
function getMime(file) {
    const lower = String(file).toLowerCase();
    if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
    if (lower.endsWith('.js')) return 'text/javascript; charset=utf-8';
    if (lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
    if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
    if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.woff2')) return 'font/woff2';
    if (lower.endsWith('.woff')) return 'font/woff';
    if (lower.endsWith('.ico')) return 'image/x-icon';
    return 'application/octet-stream';
}

let Http = {

    getFinalUrl(url) {
        if (url.indexOf('?') !== -1) {
            url = url.split('?')[0];
        }
        return url;
    },

    /**
     * 下载文件
     * @param urls
     * @param dir
     * @param mockAxios
     * @return {Promise<void>}
     */
    async downloadFiles(urls, dir = "/data", mockAxios = axios) {
        let complete = 0;
        for (let url of urls) {
            if (!!url) {
                // 1、调用下载
                await Http.downloadFile(url, dir, mockAxios);
            }
            // 2、打印总进度
            complete += 1;
            console.log(`========== 文件列表进度：${complete} / ${urls.length} ==========`)
        }
    },

    async checkImageUrl(url) {
        try {
            const response = await axios.head(url, {
                timeout: 5000, // 5秒超时
                validateStatus: (status) => true, // 不抛出错误，返回所有状态码
            });
            const {status, headers} = response;
            if (status === 200) {
                const contentType = headers['content-type'] || '';
                const contentLength = headers['content-length'] || 0;
                // 检查是否是图片类型
                const isImage = contentType.startsWith('image/');
                return {
                    valid: isImage,
                    status,
                    contentType,
                    contentLength: parseInt(contentLength),
                    message: isImage ? '有效的图片URL' : 'URL有效但不是图片',
                };
            } else {
                return {
                    valid: false,
                    status,
                    message: `HTTP状态码错误: ${status}`,
                };
            }
        } catch (error) {
            return {
                valid: false,
                error: error.message,
                message: '网络错误或URL无效',
            };
        }
    }
};

/**
 * 无侵入 axios 重试包装器
 * @param {Function} fn axios 请求方法
 * @param {number} retries 重试次数
 * @param {number} delay 初始延迟 ms
 */
function withRetry(fn, retries = 3, delay = 1000) {
    return async (...args) => {
        let lastError;

        for (let i = 0; i <= retries; i++) {
            try {
                return await fn(...args);
            } catch (err) {
                lastError = err;

                // ✅ 只对 502 / 504 / 代理失败重试
                const shouldRetry =
                    err.response?.status === 502 ||
                    err.response?.status === 504 ||
                    err.code === 'ECONNABORTED' ||
                    err.code === 'ECONNRESET';

                if (!shouldRetry || i === retries) {
                    throw err;
                }

                await new Promise(r => setTimeout(r, delay * (i + 1)));
            }
        }

        throw lastError;
    };
}

/**
 * 断点续传下载
 * @param url               下载链接
 * @param filePath          保存路径
 * @param options           透传至 axios，额外支持 onProgress, proxy
 * @return {Promise<string>} 最终文件路径
 */
function createAbortError() {
    const err = new Error('download aborted');
    err.name = 'AbortError';
    err.__isAbort = true;
    return err;
}

/** 读文件头判断真实类型：错误页（html/json）常伪装成 zip/图片，必须提前认出来 */
function sniffFile(filePath) {
    let buf;
    try {
        const fd = fs.openSync(filePath, 'r');
        buf = Buffer.alloc(12);
        fs.readSync(fd, buf, 0, 12, 0);
        fs.closeSync(fd);
    } catch {
        return {kind: 'missing', size: 0};
    }
    let size = 0;
    try { size = fs.statSync(filePath).size; } catch { /* 忽略 */ }
    const b = buf;
    if (b.slice(0, 4).toString('hex') === '504b0304' || b.slice(0, 4).toString('hex') === '504b0506' || b.slice(0, 4).toString('hex') === '504b0708') {
        return {kind: 'zip', size};
    }
    if (b.slice(0, 3).toString('hex') === 'ffd8ff') return {kind: 'jpeg', size};
    if (b.slice(0, 4).toString('hex') === '89504e47') return {kind: 'png', size};
    if (b.slice(0, 4).toString('hex') === '47494638') return {kind: 'gif', size};
    if (b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP') return {kind: 'webp', size};
    if (b.slice(0, 2).toString('ascii') === 'BM') return {kind: 'bmp', size};
    const head = b.slice(0, 12).toString('utf8').trim().toLowerCase();
    if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<')) return {kind: 'html', size};
    if (head.startsWith('{') || head.startsWith('[')) return {kind: 'json', size};
    if (size === 0) return {kind: 'empty', size};
    return {kind: 'unknown', size};
}

const IMAGE_KINDS = new Set(['jpeg', 'png', 'gif', 'webp', 'bmp', 'avif']);

/** 判断文件是否符合预期类型（下载后校验，防止把错误页当成成品） */
function fileMatches(filePath, expect) {
    const info = sniffFile(filePath);
    if (expect === 'zip') return info.kind === 'zip';
    if (expect === 'image') return IMAGE_KINDS.has(info.kind);
    if (expect === 'binary') return info.kind !== 'html' && info.kind !== 'json' && info.kind !== 'empty';
    return true;
}

function expectOfPath(filePath) {
    const ext = String(filePath || '').toLowerCase().split('.').pop();
    if (ext === 'zip' || ext === 'cbt') return 'zip';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp'].includes(ext)) return 'image';
    return '';
}

async function downloadResume(url, filePath, options = {}) {
    const { onProgress, proxy, signal, limitKBps, expect, ...axiosOpts } = options;
    const expectKind = expect || expectOfPath(filePath);
    let resumeSize = 0;
    const tmpPath = filePath + '.tmp';
    touchFileSync(tmpPath);

    if (signal?.aborted) throw createAbortError();

    // 检测已有部分文件
    if (fs.existsSync(tmpPath)) {
        try { resumeSize = fs.statSync(tmpPath).size; } catch { resumeSize = 0; }
    } else if (fs.existsSync(filePath)) {
        // 已存在也要校验：历史版本可能把 51 字节错误页存成了「成品」
        if (fileMatches(filePath, expectKind)) return filePath;
        try { fs.rmSync(filePath, {force: true}); } catch { /* 删不掉就让下面覆盖 */ }
    }

    const headers = { ...(axiosOpts.headers || {}) };
    if (resumeSize > 0) headers['Range'] = `bytes=${resumeSize}-`;

    const axiosConfig = {
        ...axiosOpts,
        url,
        method: 'GET',
        responseType: 'stream',
        headers,
        ...(proxy ? { proxy: false, httpsAgent: new (require('https-proxy-agent').HttpsProxyAgent)(proxy) } : {}),
    };

    if (signal?.aborted) throw createAbortError();
    const resp = await axios(axiosConfig);

    if (signal?.aborted) {
        resp.data?.destroy?.();
        throw createAbortError();
    }

    const failHard = (message, status) => {
        try { resp.data?.destroy?.(); } catch { /* 已结束 */ }
        try { fs.rmSync(tmpPath, {force: true}); } catch { /* 忽略 */ }
        const err = new Error(message);
        err.status = status || 502;
        return err;
    };

    // 闸一：HTTP 状态。404/403 属于「资源本身不存在」，交给上层重试策略判断
    if (resp.status !== 200 && resp.status !== 206) {
        throw failHard(`HTTP ${resp.status}`, resp.status);
    }
    // 闸二：内容类型。接口/CDN 常把错误信息用 200 + html/json 返回
    const ctype = String(resp.headers['content-type'] || '').toLowerCase();
    const looksError = ctype.includes('text/html') || ctype.includes('application/json') || ctype.includes('text/plain');
    if (looksError) {
        throw failHard(`返回的是错误页而不是文件（content-type: ${ctype || '未知'}）`, 502);
    }

    const supportRange = resp.status === 206;
    const totalLen = parseInt(resp.headers['content-length'] || '0', 10);
    const totalSize = supportRange ? resumeSize + totalLen : (totalLen || 0);

    // 限速：按 1 秒窗口限流，超额则暂停读取、窗口结束后恢复
    const limitBps = Math.max(0, Number(limitKBps) || 0) * 1024;
    let winStart = Date.now();
    let winBytes = 0;
    const attachProgress = (getDownloaded) => {
        resp.data.on('data', (chunk) => {
            onProgress?.({ complete: getDownloaded(chunk.length), total: totalSize });
            if (limitBps <= 0) return;
            const now = Date.now();
            const elapsed = now - winStart;
            if (elapsed >= 1000) { winStart = now; winBytes = chunk.length; return; }
            winBytes += chunk.length;
            if (winBytes > limitBps) {
                resp.data.pause();
                setTimeout(() => { winStart = Date.now(); winBytes = 0; resp.data.resume(); }, 1000 - elapsed).unref?.();
            }
        });
    };

    const doPipe = (writer) => {
        resp.data.pipe(writer);
        return new Promise((resolve, reject) => {
            const onAbort = () => {
                resp.data?.destroy?.();
                writer?.destroy?.();
                reject(createAbortError());
            };
            if (signal) {
                if (signal.aborted) { onAbort(); return; }
                signal.addEventListener('abort', onAbort, { once: true });
            }
            writer.on('finish', () => {
                // 闸三：长度对不上就保留 .tmp 供断点续传，不落成「成品」
                if (totalSize > 0) {
                    let got = 0;
                    try { got = fs.statSync(tmpPath).size; } catch { got = 0; }
                    if (got !== totalSize) {
                        const err = new Error(`文件不完整（${got}/${totalSize} 字节）`);
                        err.status = 502;
                        reject(err);
                        return;
                    }
                }
                try { renameSync(tmpPath, filePath); } catch (e) { reject(e); return; }
                resolve();
            });
            writer.on('error', (err) => { reject(err); });
            resp.data.on('error', (err) => { reject(err); });
        });
    };

    if (supportRange) {
        const writer = fs.createWriteStream(tmpPath, { flags: 'a' });
        let downloaded = resumeSize;
        attachProgress((len) => (downloaded += len));
        await doPipe(writer);
    } else {
        if (resumeSize > 0) { try { fs.rmSync(tmpPath); } catch {} resumeSize = 0; }
        const writer = fs.createWriteStream(tmpPath);
        let downloaded = 0;
        attachProgress((len) => (downloaded += len));
        await doPipe(writer);
    }

    // 闸四：文件魔数。错误页可能伪装成任何 content-type，只有文件头骗不了人
    if (!fileMatches(filePath, expectKind)) {
        const info = sniffFile(filePath);
        try { fs.rmSync(filePath, {force: true}); } catch { /* 忽略 */ }
        const err = new Error(`下载到的不是有效文件（识别为 ${info.kind}，${info.size} 字节）`);
        err.status = 502;
        throw err;
    }
    return filePath;
}

module.exports = {
    activeApiHost,
    replaceOriginHost,
    saveAxiosResponse,
    getResponseStream,
    getAxiosResponseText,
    url2DataPath,
    getMime,
    withRetry,
    toQueryString,
    fetchAllPageData,
    guardStream,
    downloadResume,
    sniffFile,
    fileMatches,
    ...Http
};
