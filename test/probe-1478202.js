'use strict';

const {prepareSearchTitle, extractJaTitle, matchTitle, normalizeTitle} = require('../packages/core/src/scrapers/normalize');
const scrapers = require('../packages/core/src/scrapers');

const CASES = [
    '[犬江しんすけ] お鄰の贄 [中國翻譯] [無修正] [DL版]',
    '[兔司姬汉化组] (C96) [ジンガイマキョウ (犬江しんすけ)] お邻の贽 再会した幼驯染の家でおきたこと。',
    '[甜族星人x我不看本子汉化] [Maritozzo (とく村长)] 引っ越し先はえっちなギャル凭きワンルーム！？ [中国翻译] [DL版]',
    '[悠木ヒロ] 僕は谁と付き合えばいいのだろうか [中国翻译] [禁漫去码]',
];

async function main() {
    for (const name of CASES) {
        console.log(JSON.stringify({extract: extractJaTitle(name), query: prepareSearchTitle(name)}));
    }
    const raw = CASES[0];
    const query = prepareSearchTitle(raw);
    if (query.includes('犬江')) throw new Error('还在用作者名搜索');
    const localLen = normalizeTitle(query).length;
    const sequelMark = /(?:・|#|＃)\s*[0-9一二三四五六七八九十壱弐参肆伍]|総集編|OVA|第\s*\d+/;
    const winners = {};
    for (const id of ['k-manga', 'doujin-kakaku', 'toranoana']) {
        const found = await scrapers.searchByTitle(id, query);
        let best = null;
        for (const cand of found.results || []) {
            const m = matchTitle(raw, cand.title || '');
            if (!m || m.score < 0.88) continue;
            if (!best || m.score > best.score) {
                best = {...m, cand};
                continue;
            }
            if (m.score < best.score) continue;
            const nextSeq = sequelMark.test(cand.title || '') ? 1 : 0;
            const curSeq = sequelMark.test(best.cand.title || '') ? 1 : 0;
            const nextGap = Math.abs(normalizeTitle(cand.title || '').length - localLen);
            const curGap = Math.abs(normalizeTitle(best.cand.title || '').length - localLen);
            if (nextSeq < curSeq || (nextSeq === curSeq && nextGap < curGap)) best = {...m, cand};
        }
        winners[id] = best;
        console.log(JSON.stringify({
            id,
            n: (found.results || []).length,
            best: best ? {title: best.cand.title, code: best.cand.code || '', url: best.cand.url, score: best.score} : null,
        }));
    }
    if (!winners['k-manga'] || /禁書目録/.test(winners['k-manga'].cand.title || '')) {
        throw new Error('王国仍然对上禁书目录');
    }
    if (winners['doujin-kakaku']?.cand?.code !== 'd_228046') {
        throw new Error(`品番不是原作 d_228046，而是 ${winners['doujin-kakaku']?.cand?.code || '无'}`);
    }
    const wrong = matchTitle(raw, 'とある魔術の禁書目録 犬江しんすけ');
    if (wrong) throw new Error('作者名仍然能对上别的作品');
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
