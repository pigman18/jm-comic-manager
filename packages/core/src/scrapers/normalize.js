'use strict';

/**
 * 标题归一化与匹配。
 * 刮削源按 FANZA 品番建页，本地库只有 JM 标题。标题的固定写法是：
 *   [汉化组] (活动) [社团 (作者)] 作品名 (原作) [翻译标记] [DL版]
 * 作品名是去掉标记和署名之后的正文；正文里如果同时有中文译名和日文原名，用日文那段。
 * 比对时作品名必须落在站点标题的开头或分隔符后面，避免作者名撞进别的书。
 */

const KANA = /[\u3040-\u309f\u30a0-\u30ff]/;

/**
 * OpenCC 简→日 转换器（一次性构造，词典较大，懒加载）。
 * 本地库标题是「简体/繁体/日文旧字形」三态混用，源站是日文新字体。
 * 手工枚举字形注定漏（优/夺/贫/狱/业… 几千字），所以主用 OpenCC 的 cn->jp 覆盖简体与繁体，
 * 手工表 VARIANT_TO_JA 仅兜底 OpenCC 没处理的日文特有旧字形（獣/贄/憑…）。
 * 若 opencc-js 未安装（如精简构建），退化为只用手工表，行为与旧版一致。
 */
const openccToJp = (() => {
    try {
        const OpenCC = require('opencc-js');
        const conv = OpenCC.Converter({from: 'cn', to: 'jp'});
        // 自检：正确日文字必须幂等，否则说明词典异常，放弃 opencc
        if (conv('獣') !== '獣' || conv('強') !== '強') return null;
        return conv;
    } catch {
        return null;
    }
})();

/** 括号里的搬运标记。只用来丢掉整段括号，不用在正文里搜，以免书名里的「中文」被误删 */
const TAG = /漢化|汉化|翻譯|翻译|機翻|机翻|重嵌|嵌字|去码|去碼|無修正|无修正|DL版|Digital|中文版|中國語|中国语|中國翻譯|中国翻译|Chinese|禁漫|掃圖|扫图|AI\s*生成|見本|カラー化/i;
const TAG_EXACT = /^(?:English|Chinese|Digital|DL版|中文|中國|中国|日本語|日本语|オリジナル|Original)$/i;

/** 活动、杂志、原作括注，不是作品名 */
const EVENT = /^(?:C\d{2,3}|COMIC1.*|SC\d{4}.*|FF\d+|例大祭.*|コミケ.*|サンクリ.*|こみトレ.*|同人(?:CG集|誌|志))$/i;
const MAGAZINE = /COMIC|コミック|月[號号]/;
const PAGE = /^(?:\d+p|\d{1,4}|全\d+[页頁])$/i;

/** 续篇、总集编、OVA。本地标题自己带了卷号时不再因此扣分 */
const VOLUME = /(?:・|#|＃)\s*[0-9一二三四五六七八九十壱弐参肆伍]|総集編|OVA|第\s*\d+|[前後]編/;

/**
 * CJK 字形 -> 标准日文新字体（JIS shinjitai）的映射。
 *
 * 为什么需要这张表：
 *   本地 JM 库的标题是「简体 / 繁体 / 日文旧字形」三态混用的：
 *   汉化组用简体（兽/学/战），港台用繁体（獸/學/戰），也有直接带日文旧字形的（盜/畫）。
 *   而刮削源全是日文站，标题用 JIS 新字体（獣/学/戦/盗/画）。
 *   比对定理：本地判断用的 `normalizeTitle` 必须把左侧三种变体全部折回新字体，
 *   否则同本书会因为「獸≠獣」这一个字就判成不匹配（JM 1494198 就是栽在这）。
 *
 * 分三张子表，各自来源可靠、只收录「确实不同字形」的对：
 *   SIMPLIFIED_TO_JA  简体字（汉化组）        -> 日文新字体
 *   TRADITIONAL_TO_JA 繁体字 / 日文旧字形     -> 日文新字体
 *   两者在 foldVariants 里合并成一张查找表。
 *
 * 原则：只放高置信度、两侧字形确实不同的；字形本来就相同的汉字不写（写成恒等是噪音）。
 */
const SIMPLIFIED_TO_JA = {
    谁: '誰', 说: '説', 这: '這', 为: '為', 无: '無', 见: '見', 听: '聴', 读: '読',
    战: '戦', 广: '広', 户: '戸', 气: '気', 电: '電', 车: '車', 门: '門', 问: '問',
    间: '間', 时: '時', 从: '従', 个: '個', 对: '対', 应: '応', 开: '開', 关: '関',
    长: '長', 东: '東', 乐: '楽', 买: '買', 卖: '売', 头: '頭', 图: '図', 团: '団',
    实: '実', 师: '師', 带: '帯', 张: '張', 弹: '弾', 归: '帰', 录: '録', 态: '態',
    总: '総', 恶: '悪', 惊: '驚', 惯: '慣', 愿: '願', 戏: '戯', 护: '護', 报: '報',
    择: '択', 换: '換', 摄: '摂', 显: '顕', 晓: '暁', 机: '機', 杀: '殺', 杂: '雑',
    权: '権', 极: '極', 构: '構', 标: '標', 样: '様', 桥: '橋', 检: '検', 爱: '愛',
    现: '現', 盐: '塩', 盖: '蓋', 盘: '盤', 矿: '鉱', 码: '碼', 离: '離', 种: '種',
    积: '積', 笔: '筆', 简: '簡', 类: '類', 紧: '緊', 纪: '紀', 约: '約', 级: '級',
    红: '紅', 纯: '純', 纸: '紙', 练: '練', 组: '組', 细: '細', 织: '織', 经: '経',
    给: '給', 统: '統', 续: '続', 维: '維', 综: '総', 绿: '緑', 缓: '緩', 缘: '縁',
    网: '網', 罗: '羅', 罚: '罰', 习: '習', 联: '連', 职: '職', 胜: '勝', 脑: '脳',
    脸: '顔', 艺: '芸', 节: '節', 药: '薬', 荣: '栄', 莲: '蓮', 营: '営', 蓝: '藍',
    补: '補', 观: '観', 规: '規', 视: '視', 览: '覧', 觉: '覚', 讲: '講', 论: '論',
    设: '設', 证: '証', 评: '評', 识: '識', 词: '詞', 译: '訳', 试: '試', 诚: '誠',
    话: '話', 语: '語', 请: '請', 调: '調', 谈: '談', 谢: '謝', 贝: '貝', 负: '負',
    财: '財', 责: '責', 货: '貨', 质: '質', 贵: '貴', 费: '費', 资: '資', 赞: '賛',
    转: '転', 轮: '輪', 软: '軟', 轻: '軽', 载: '載', 较: '較', 边: '辺', 达: '達',
    过: '過', 运: '運', 还: '還', 进: '進', 远: '遠', 连: '連', 适: '適', 选: '選',
    遗: '遺', 邮: '郵', 邻: '隣', 鄰: '隣', 钟: '鐘', 钢: '鋼', 钱: '銭', 铁: '鉄', 银: '銀',
    键: '鍵', 镜: '鏡', 闭: '閉', 阳: '陽', 阴: '陰', 阶: '階', 际: '際', 陆: '陸',
    险: '険', 难: '難', 顶: '頂', 项: '項', 顺: '順', 顾: '顧', 领: '領', 题: '題',
    颜: '顔', 额: '額', 风: '風', 飞: '飛', 饭: '飯', 饮: '飲', 馆: '館', 马: '馬',
    验: '験', 鱼: '魚', 鸟: '鳥', 龙: '竜', 龟: '亀',
    贽: '贄', 驯: '馴', 姬: '姫', 强: '強', 涩: '渋', 兽: '獣', 凭: '憑',
    // 译者把日文书名里的字用简体写残了，得折回标准日文字形（否则日文站搜不着）：
    // 优しい→優しい、夺われる→奪われる、梦想→夢想、绝→絶、败→敗。
    // 优/夺/梦/绝/败 是简体，優/奪/夢/絶/敗 才是标准日文。
    优: '優', 夺: '奪', 梦: '夢', 绝: '絶', 败: '敗',
};

/**
 * 繁体字 / 日文旧字形 -> 日文新字体。
 * 与简体表不同，这些字形在库标题里非常常见，且源站绝不使用——漏掉就整本没法匹配。
 * 逐条都是「传统写法」(kyūjitai / 港台繁体 / 简体对应的繁体) -> JIS 新字体 的高置信对。
 */
const TRADITIONAL_TO_JA = {
    // 字形最典型差异
    '獸':'獣','龍':'竜','萬':'万','龜':'亀','點':'点','亂':'乱','雙':'双','變':'変','歡':'歓',
    // 日常生活高频字（据 15 万条库标题频率筛选，全部为「繁体/旧字形 -> 新字体」真正不同形的对）
    '國':'国','號':'号','學':'学','會':'会','畫':'画','樂':'楽','戀':'恋','體':'体','發':'発','氣':'気',
    '歲':'歳','寢':'寝','惡':'悪','戲':'戯','錄':'録','對':'対','與':'与','轉':'転','關':'関','實':'実','戰':'戦','爭':'争','舉':'挙','擊':'撃',
    '溫':'温','歸':'帰','當':'当','燒':'焼','攝':'摂','條':'条','圓':'円','廣':'広','覺':'覚','讀':'読',
    '將':'将','彈':'弾','數':'数','營':'営','觀':'観','單':'単','擇':'択','讓':'譲','繼':'継','疊':'畳',
    '舊':'旧','斷':'断','劍':'剣','參':'参','貳':'弐','隨':'随','產':'産','賣':'売','藥':'薬','鄉':'郷',
    '聲':'声','蟲':'虫','盜':'盗','獻':'献','醫':'医','廢':'廃','區':'区','應':'応','檢':'検','寫':'写',
    '寶':'宝','邊':'辺','擴':'拡','濟':'済','樓':'楼','榮':'栄','虛':'虚','雜':'雑','圍':'囲','燈':'灯',
    '藝':'芸','證':'証','權':'権','懷':'懐','輕':'軽','續':'続','靜':'静','觸':'触','團':'団','處':'処',
    '墮':'堕','縣':'県','曆':'暦','晝':'昼','滿':'満','澤':'沢','濱':'浜','灣':'湾','殘':'残','鐵':'鉄',
    '黃':'黄','輛':'両','慘':'惨','乘':'乗','曉':'暁','豐':'豊','辭':'辞','遲':'遅','穩':'穏','廳':'庁',
    '從':'従','德':'徳','徵':'徴','壓':'圧','壽':'寿','專':'専','步':'歩','沒':'没','淨':'浄','涉':'渉',
    '狀':'状','獨':'独','礙':'碍','祕':'秘','禮':'礼','祿':'禄','竊':'窃','竅':'窍','壞':'壊','籠':'篭',
    '篇':'編','絲':'糸','繩':'縄','緣':'縁','總':'総','繪':'絵','艷':'艶','藏':'蔵','釐':'厘','齡':'齢',
    '齋':'斎','齊':'斉','黑':'黒','默':'黙','髮':'髪','鬆':'松','驛':'駅','驅':'駆','閒':'間','隱':'隠','顏':'顔',
    '顯':'顕','孃':'嬢',
};

/** 简体专用 + 繁体/旧字形 合成一张转日文字形查找表 */
const VARIANT_TO_JA = Object.assign({}, SIMPLIFIED_TO_JA, TRADITIONAL_TO_JA);

/** 把简体/繁体/旧字形汉字折回日文新字体（不改变假名、英文、本来就是日文字形的汉字） */
function foldVariants(value) {
    const src = String(value || '');
    if (!src) return '';
    // 先 OpenCC cn->jp 覆盖简体/繁体（几千字），再逐字用手工表兜底日文特有旧字形
    const base = openccToJp ? openccToJp(src) : src;
    return Array.from(base).map((ch) => VARIANT_TO_JA[ch] || ch).join('');
}

function authorNames(authors) {
    const list = Array.isArray(authors) ? authors : [];
    const names = [];
    for (const raw of list) {
        const text = String(raw || '').trim();
        if (!text) continue;
        names.push(text.replace(/\s+/g, ''));
        const bare = text.replace(/^[（(]+|[)）]+$/g, '').replace(/\s+/g, '');
        if (bare) names.push(bare);
    }
    return names;
}

function sameName(text, names) {
    const value = String(text || '').replace(/\s+/g, '');
    if (!value) return false;
    return names.some((name) => name && (value === name || value.replace(/[()（）]/g, '') === name));
}

/** [社团 (作者)] 这种署名括号。只有后面还有别的标题候选时才丢掉 */
function isCircleCredit(text) {
    return /^[^()（）[\]【】]{1,32}[（(][^()（）]{1,32}[)）]$/.test(String(text || '').trim());
}

function isMeta(token) {
    const text = String(token.text || '').trim();
    if (!text) return true;
    if (token.kind === 'text') return PAGE.test(text);
    // 方括号里若是「(COMIC 杂志 …)正文」这种杂志括注后还带书名的写法，不能整段当标记丢掉，
    // 否则杂志名里的 DL版/年號 会命中下面的 TAG 子串，把整本书名扔掉、只剩作者可抽。
    // 剥掉开头的杂志括注后若还剩实质正文，就按书名段保留。
    if (token.kind === 'bracket') {
        const afterMag = text.replace(/^[（(](?:COMIC|コミック|月[號号]).{0,60}[)）]/, '').trim();
        if (afterMag && afterMag !== text) {
            const rest = afterMag
                .replace(new RegExp(TAG.source, 'g'), '')
                .replace(/[\d年月號号\s\-_・.:;!?~〜'"“”‘’/\\|+=*&%$#@^<>{}「」『』、。，：；！？()（）[\]【】]+/g, '');
            if (rest) return false;
        }
    }
    if (TAG.test(text) || TAG_EXACT.test(text) || PAGE.test(text) || EVENT.test(text)) return true;
    return token.kind === 'paren' && MAGAZINE.test(text);
}

/** 按出现顺序拆成正文、方括号、圆括号。圆括号不跨方括号嵌套 */
function tokenize(name) {
    const source = String(name || '');
    const re = /[[【]([^\]】]*)[\]】]|[（(]([^)）]*)[)）]/g;
    const tokens = [];
    let last = 0;
    let matched;
    while ((matched = re.exec(source))) {
        const text = source.slice(last, matched.index).replace(/\s+/g, ' ').trim();
        if (text) tokens.push({kind: 'text', text});
        const inner = String(matched[1] != null ? matched[1] : matched[2] || '').replace(/\s+/g, ' ').trim();
        if (inner) tokens.push({kind: matched[1] != null ? 'bracket' : 'paren', text: inner});
        last = matched.index + matched[0].length;
    }
    const tail = source.slice(last).replace(/\s+/g, ' ').trim();
    if (tail) tokens.push({kind: 'text', text: tail});
    return tokens;
}

function cleanTitle(value) {
    return String(value || '')
        .replace(/[[\]【】]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[-–—·]\s*/, '')
        .trim();
}

/**
 * 抽出用来搜索和比对的作品名。
 * authors 是 comic_meta.author。不传也能工作：正文优先于括号，最后一个非标记括号当作书名。
 */
function extractJaTitle(name, authors) {
    const names = authorNames(authors);
    const kept = tokenize(name).filter((token) => !isMeta(token) && !sameName(token.text, names));
    // 署名括号在作品名前面。只丢掉「后面还有标题」的 [社团 (作者)]，避免把书名里的括注删掉
    const usable = kept.filter((token, index) => {
        if (token.kind !== 'bracket' || !isCircleCredit(token.text)) return true;
        return !kept.slice(index + 1).some((later) => later.kind === 'text' || later.kind === 'bracket');
    });

    const texts = usable.filter((token) => token.kind === 'text');
    const withKana = texts.filter((token) => KANA.test(token.text));
    const pool = withKana.length ? withKana : texts;
    if (pool.length) {
        let best = pool[0];
        for (const token of pool.slice(1)) {
            if (token.text.length >= best.text.length) best = token;
        }
        return cleanTitle(best.text);
    }
    const brackets = usable.filter((token) => token.kind === 'bracket');
    if (brackets.length) return cleanTitle(brackets[brackets.length - 1].text);
    const parens = usable.filter((token) => token.kind === 'paren');
    if (parens.length) return cleanTitle(parens[parens.length - 1].text);
    return '';
}

/** 比对用：NFKC、去括号、去标点空格、简体折回日文。分隔符会消失，所以开头判断用这个 */
function normalizeTitle(value) {
    return foldVariants(String(value || ''))
        .normalize('NFKC')
        .replace(/[[【][^\]】]*[\]】]/g, '')
        .replace(/[（(][^)）]*[)）]/g, '')
        .toLowerCase()
        .replace(/第?\s*\d+\s*[話话巻卷章]/g, '')
        .replace(/\b(vol|step|part|act)\.?\s*\d+/gi, '')
        .replace(/[\s\-_·・.,:;!?~〜'"“”‘’/\\|+=*&%$#@^<>{}「」『』、。，：；！？]/g, '');
}

/** 保留空格和标点，用来判断作品名是不是落在分隔符后面 */
function softTitle(value) {
    return foldVariants(String(value || '')).normalize('NFKC').toLowerCase();
}

/**
 * 搜索词就是抽出的作品名，不再退回整条原始标题。
 * 整条标题里有作者和汉化组，拿去搜索会命中这个人的其他书。
 */
function prepareSearchTitle(name, authors) {
    return foldVariants(extractJaTitle(name, authors));
}

const BOUNDARY = /[\s\-_·・.,:;!?~〜'"“”‘’/\\|+=*&%$#@^<>{}「」『』、。，：；！？[\]【】()（）]/;

function atBoundary(haystack, needle) {
    if (!needle) return false;
    let from = 0;
    while (from <= haystack.length - needle.length) {
        const index = haystack.indexOf(needle, from);
        if (index < 0) return false;
        if (index === 0 || BOUNDARY.test(haystack[index - 1])) return true;
        from = index + 1;
    }
    return false;
}

/** 字符二元组 Jaccard 相似度，给「标题有改动」的情况兜底 */
function similarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const grams = (s) => {
        const set = new Set();
        for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
        return set;
    };
    const ga = grams(a);
    const gb = grams(b);
    if (!ga.size || !gb.size) return 0;
    let hit = 0;
    for (const g of ga) if (gb.has(g)) hit++;
    return hit / (ga.size + gb.size - hit);
}

/**
 * 本地作品名和站点标题是否同一本。
 * 作品名要整段对上，或者站点标题以它开头，或者它出现在空格、标点后面。
 * 夹在别的书名中间的作者名不算。短于 4 字只接受完全一致。
 */
function matchTitle(localName, candidateTitle, authors) {
    const picked = extractJaTitle(localName, authors);
    const local = normalizeTitle(picked);
    const cand = normalizeTitle(candidateTitle);
    if (!local || !cand) return null;
    if (cand === local) return {score: 1, method: 'exact'};
    if (local.length < 4) return null;
    if (cand.startsWith(local)) return {score: 0.95, method: 'prefix'};
    if (cand.length >= 8 && local.startsWith(cand)) return {score: 0.9, method: 'prefix-rev'};
    if (atBoundary(softTitle(candidateTitle), softTitle(picked))) return {score: 0.95, method: 'boundary'};
    return null;
}

/**
 * 分数相同的时候，没有卷号的优先，其次长度更接近本地作品名。
 * 短标题会同时撞上「・弐」「総集編」。
 */
function betterCandidate(localTitle, current, next) {
    if (!current) return true;
    if (!next) return false;
    if (next.score !== current.score) return next.score > current.score;
    const penalize = !VOLUME.test(localTitle || '');
    const volume = (title) => (penalize && VOLUME.test(title || '') ? 1 : 0);
    if (volume(next.title) !== volume(current.title)) return volume(next.title) < volume(current.title);
    const localLen = normalizeTitle(localTitle).length;
    const gap = (title) => Math.abs(normalizeTitle(title).length - localLen);
    return gap(next.title) < gap(current.title);
}

module.exports = {
    KANA,
    extractJaTitle,
    prepareSearchTitle,
    foldVariants,
    normalizeTitle,
    similarity,
    matchTitle,
    betterCandidate,
};
