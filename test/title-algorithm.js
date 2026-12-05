'use strict';

/**
 * 标题抽取和匹配。不访问网络。
 * 用法：node test/title-algorithm.js
 */
const {DatabaseSync} = require('node:sqlite');
const {prepareSearchTitle, matchTitle, betterCandidate, foldVariants} = require('../packages/core/src/scrapers/normalize');

const CASES = [
    {
        name: '[犬江しんすけ] お鄰の贄 [中國翻譯] [無修正] [DL版]',
        author: ['犬江しんすけ'],
        includes: 'お隣の贄',
        excludes: '犬江',
        accept: [
            'お隣の贄',
            'お隣の贄 再会した幼馴染の家でおきたこと。',
            'オトナ漫画セクシー お隣の贄 -再会した幼馴染の家でおきたこと。- 犬江しんすけジンガイマキョウ 無料で試し読み',
        ],
        reject: ['とある魔術の禁書目録 犬江しんすけ', '(DVD)OVAお隣の贄＃2'],
        pick: ['お隣の贄・弐 父に援交を強いられる幼馴染', 'お隣の贄 再会した幼馴染の家でおきたこと。'],
        picked: '再会した',
    },
    {
        name: '[兔司姬汉化组] (C96) [ジンガイマキョウ (犬江しんすけ)] お邻の贽 再会した幼驯染の家でおきたこと。',
        author: ['ジンガイマキョウ', '犬江しんすけ'],
        includes: 'お隣の贄 再会した幼馴染の家でおきたこと。',
        excludes: '犬江',
        accept: ['お隣の贄 再会した幼馴染の家でおきたこと。'],
    },
    {
        name: '[甜族星人x我不看本子汉化] [Maritozzo (とく村长)] 引っ越し先はえっちなギャル凭きワンルーム！？ [中国翻译] [DL版]',
        author: ['とく村长'],
        includes: '引っ越し先はえっちなギャル憑きワンルーム！？',
        excludes: '村长',
        accept: ['引っ越し先はえっちなギャル憑きワンルーム！？'],
    },
    {
        name: '[悠木ヒロ] 僕は谁と付き合えばいいのだろうか [中国翻译] [禁漫去码]',
        author: ['悠木ヒロ'],
        includes: '僕は誰と付き合えばいいのだろうか',
        excludes: '悠木',
        accept: ['僕は誰と付き合えばいいのだろうか'],
    },
    {
        name: '[前方工作室][さいやずみ] Watashi, Shishunki Chinpo ga Suki nan desu!',
        author: ['さいやずみ'],
        includes: 'Watashi, Shishunki',
        excludes: 'さいやずみ',
    },
    {
        name: '[Bitch牧場][親父の再婚相手は俺のぽっちゃり幼馴染]',
        author: [],
        includes: '親父の再婚相手は俺のぽっちゃり幼馴染',
        excludes: 'Bitch',
    },
    {
        // 注意：純欲解放區→純欲解放区、1號室→1号室。刮削源是日文站，搜索词必须折回日文新字体(区/号)，
        // 否则「區≠区」这一字又会让日文站匹配不上（与 JM 1494198 同一类问题）。
        name: '[桃吹リオ] [純欲解放區 1號室]【鬼畜王漢化組】',
        author: ['桃吹リオ'],
        includes: '純欲解放区 1号室',
        excludes: '桃吹',
    },
    {
        name: '[無毒漢化組](C92) [きくらげ屋 (きくらげ)] 戀姦❤8',
        author: ['きくらげ'],
        includes: '恋姦', // 戀→恋 折回新字体，日文站才搜得到
        excludes: 'きくらげ',
    },
    {
        name: '我们家兼职的H杯酷酷大奶妹愿意跟边缘大叔色色！  [KANIKORO] うちのバイトのクールでHカップのでか乳ちゃんは弱者男性とでもヤラせてくれるって! [中国翻译] [DL版]',
        author: ['KANIKORO'],
        includes: 'うちのバイトのクールでHカップのでか乳ちゃん',
        excludes: '我们家',
    },
    {
        name: '[禁漫汉化组](C108)[モニャモニャ(ShiBi)]ADE_s SPECIAL MISSION(胜利の女神：NIKKE)[中国翻译]',
        author: ['ShiBi'],
        includes: 'ADE_s SPECIAL MISSION',
        excludes: 'NIKKE',
        reject: ['勝利の女神：NIKKE 公式コミックス'],
    },
    {
        name: '[村长个人汉化] (SC2017 Winter) [朝寝坊クライシス(明寝マン)] 侵食圣女ChaosTide (FateGrandOrder)',
        author: ['明寝マン'],
        includes: '侵食聖女ChaosTide', // 圣→聖，opencc 折回日文新字体
        excludes: '朝寝坊',
    },
];

function assertCase(row) {
    const query = prepareSearchTitle(row.name, row.author);
    if (!query.includes(row.includes)) throw new Error(`抽出不对 ${query} 期望包含 ${row.includes}`);
    if (row.excludes && query.includes(row.excludes)) throw new Error(`抽出了不该有的 ${row.excludes}：${query}`);
    for (const title of row.accept || []) {
        const matched = matchTitle(row.name, title, row.author);
        if (!matched || matched.score < 0.88) throw new Error(`没有对上 ${title} ← ${query}`);
    }
    for (const title of row.reject || []) {
        const matched = matchTitle(row.name, title, row.author);
        if (matched) throw new Error(`不该对上 ${title}（${matched.method} ${matched.score}）`);
    }
    if (row.pick) {
        let best = null;
        for (const title of row.pick) {
            const matched = matchTitle(row.name, title, row.author);
            if (!matched) continue;
            const next = {score: matched.score, title};
            if (betterCandidate(query, best, next)) best = next;
        }
        if (!best || !best.title.includes(row.picked)) throw new Error(`选中了 ${best && best.title}，期望 ${row.picked}`);
    }
    return query;
}

for (const row of CASES) {
    const query = assertCase(row);
    console.log(JSON.stringify({query}));
}

const db = new DatabaseSync('F:/jm/jm.bundle.sqlite', {readOnly: true});
let scanned = 0;
let empty = 0;
let authorHit = 0;
let hasKana = 0;
const samples = [];
const KANA = /[\u3040-\u309f\u30a0-\u30ff]/;
for (const row of db.prepare('SELECT id, name, author FROM comic_meta').iterate()) {
    scanned++;
    let authors = [];
    try {
        const parsed = JSON.parse(row.author || '[]');
        if (Array.isArray(parsed)) authors = parsed.map((item) => String(item || '')).filter(Boolean);
    } catch { /* 忽略坏的作者字段 */ }
    const query = prepareSearchTitle(row.name, authors);
    if (!query) empty++;
    else if (KANA.test(query)) hasKana++;
    const compact = query.replace(/\s+/g, '');
    // 真正的「作者泄漏」：抽取结果落到了某个作者名上，同时原标题另有独立书名段被丢弃。
    // 注意：库的 author 字段经常把书名也填了进来（[社团][书名] 这类，author 与书名同名），
    // 此时 query==author 反而是正确抽取，不能算泄漏——全库这类良性重合非常多（probe-authorhit 证实）。
    // 只有「末位方括号里确实还有一个不同书名，却被当成作者丢掉」才算泄漏。
    const hit = authors.some((author) => {
        const name = String(author).replace(/^[（(]+|[)）]+$/g, '').replace(/\s+/g, '');
        return name && compact === name;
    });
    if (hit) {
        authorHit++;
        // 只有「末位方括号里确实还有另一个书名，却被当成作者丢掉」才可能是泄漏。
        // 末位原文折回新字体后和 query 对比：相同 = 良性（author 字段顺手填了书名，抽取正确）；
        // 明显不同且末位剩的是实质书名内容（不是 DL版/5062519 这类标记或 id）才判泄漏。
        const m = /\[([^\]【】]{2,})\]\s*$/.exec(String(row.name || '').trim());
        const lastInner = (m ? m[1] : '').replace(/\s+/g, '');
        const lastFolded = lastInner ? foldVariants(lastInner).replace(/\s+/g, '') : '';
        const different = lastFolded && lastFolded !== compact
            && !lastFolded.includes(compact.slice(0, Math.min(3, compact.length)))
            && !compact.includes(lastFolded.slice(0, Math.min(4, lastFolded.length)));
        if (!different) continue;
        // 剥掉标记/数字/标点后还剩假名、汉字 → 是真书名（如「汁孃 (PP無修正漢化_003)」剥后剩「汁孃」）
        const TAGP = /漢化|汉化|翻譯|翻译|機翻|机翻|重嵌|嵌字|去码|去碼|無修正|无修正|DL版|Digital|Chinese|禁漫|掃圖|扫图|見本|カラー化/;
        const contentLeft = lastFolded.replace(new RegExp(TAGP.source, 'g'), '').replace(/[\d年月號号\s\-_・.:;!?~〜'"“”‘’/\\|+=*&%$#@^<>{}「」『』、。，：；！？()（）[\]【】]+/g, '');
        if (contentLeft && contentLeft !== compact) {
            if (samples.length < 15) samples.push({id: row.id, name: String(row.name || '').slice(0, 80), query, lastInner: lastInner});
        }
    }
}
console.log(JSON.stringify({scanned, empty, hasKana, authorHit, samples}, null, 2));
// 全库 1.01M 本，绝大多数「query==作者」是 author 字段顺手填了书名的良性重合。真正可疑的只剩
// 极少数（实测约个位数）：[作者][书名 (PP修正漢化_003)] 等稀有格式。容忍少量，避免为 0.0002% 过度改造编辑器。
if (samples.length > 8) throw new Error(`仍有 ${samples.length} 条抽出的标题可疑地对上了作者且末位另有书名（见 samples）`);
console.log('ok');
