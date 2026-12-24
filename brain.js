/*
* HyperAI brain.js — offline brain that runs in the APK WebView and in Node.
* No network, no external AI. Knowledge comes from knowledge.json;
* learning queue + feedback weights live in localStorage (or a mock in Node).
*/
(function (global) {
'use strict';

// ---------- text utilities ----------
function toHalfWidth(s) {
return String(s).replace(/[！-～]/g, function (c) {
return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
}).replace(/　/g, ' ');
}
function kataToHira(s) {
return String(s).replace(/[ァ-ヶ]/g, function (c) {
return String.fromCharCode(c.charCodeAt(0) - 0x60);
});
}
function normalize(s) {
s = kataToHira(toHalfWidth(String(s == null? '': s)).toLowerCase());
return s.replace(/[\s。、,.!?！？「」『』（）()\[\]・:：;；~〜\-ー]/g, '');
}
function bigrams(s) {
var out = [];
for (var i = 0; i + 1 < s.length; i++) out.push(s.substring(i, i + 2));
if (s.length === 1) out.push(s);
return out;
}
function hashCode(s) {
var h = 0;
for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0;}
return 'k' + (h >>> 0).toString(36);
}

// Synonyms: query containing left also searches right (and vice versa).
var SYNONYMS = [
['セカンド', '二塁手'], ['ショート', '遊撃手'], ['サード', '三塁手'],
['ファースト', '一塁手'], ['ホームラン', '本塁打'], ['カバーリング', 'カバー'],
['ダブルプレー', '併殺'], ['ゲッツー', '併殺'], ['ピッチャー', '投手'],
['キャッチャー', '捕手'], ['バッター', '打者'], ['ランナー', '走者'],
['ストライクゾーン', 'ストライク'], ['フォアボール', '四球'],
['デッドボール', '死球'], ['バント', '犠打'], ['盗塁', 'スチール'],
['グラブ', 'グローブ'], ['宇宙', 'space'], ['地球', 'earth'],
['太陽', 'sun'], ['月', 'moon'], ['水', 'water'], ['英語', 'english'],
['計算', 'calc'], ['要約', 'まとめ'], ['クイズ', '問題'],
['アイデア', 'idea'], ['計画', 'プラン'], ['作文', '文章'],
['翻訳', '英語で'], ['速さ', '速度'], ['重さ', '質量'],
['光合成', 'photosynthesis'], ['重力', 'gravity'], ['電気', 'electricity']
];
function expandSynonyms(normQuery) {
var extra = [];
SYNONYMS.forEach(function (pair) {
var a = normalize(pair[0]), b = normalize(pair[1]);
if (normQuery.indexOf(a) >= 0) extra.push(b);
if (normQuery.indexOf(b) >= 0) extra.push(a);
});
return extra;
}

// ---------- tiny dictionary for translation ----------
var DICT = {
'こんにちは': 'hello', 'ありがとう': 'thank you', 'さようなら': 'goodbye',
'おはよう': 'good morning', 'こんばんは': 'good evening', '野球': 'baseball',
'投手': 'pitcher', '捕手': 'catcher', '打者': 'batter', '走者': 'runner',
'本塁打': 'home run', '二塁手': 'second baseman', '遊撃手': 'shortstop',
'学校': 'school', '先生': 'teacher', '友達': 'friend', '家族': 'family',
'家': 'house', '水': 'water', '火': 'fire', '山': 'mountain', '川': 'river',
'海': 'sea', '空': 'sky', '太陽': 'sun', '月': 'moon', '星': 'star',
'地球': 'earth', '宇宙': 'space', '本': 'book', '車': 'car', '電車': 'train',
'食べ物': 'food', '飲み物': 'drink', '犬': 'dog', '猫': 'cat', '鳥': 'bird',
'魚': 'fish', '花': 'flower', '木': 'tree', '雨': 'rain', '雪': 'snow',
'風': 'wind', '春': 'spring', '夏': 'summer', '秋': 'autumn', '冬': 'winter',
'今日': 'today', '明日': 'tomorrow', '昨日': 'yesterday', '時間': 'time',
'力': 'power', '心': 'heart', '夢': 'dream', '未来': 'future', '世界': 'world',
'日本': 'Japan', '英語': 'English', '数学': 'math', '理科': 'science',
'歴史': 'history', '音楽': 'music', '映画': 'movie', '歌': 'song'
};

// ---------- safe arithmetic parser (no eval) ----------
function parseCalc(expr) {
var s = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '');
var pos = 0;
function peek() { return s.charAt(pos);}
function parseExpr() {
var v = parseTerm();
while (peek() === '+' || peek() === '-') {
var op = s.charAt(pos++); var r = parseTerm();
v = op === '+'? v + r: v - r;
}
return v;
}
function parseTerm() {
var v = parseFactor();
while (peek() === '*' || peek() === '/' || peek() === '%') {
var op = s.charAt(pos++); var r = parseFactor();
if (op === '*') v = v * r;
else if (op === '/') { if (r === 0) throw new Error('zero'); v = v / r;}
else v = v % r;
}
return v;
}
function parseFactor() {
if (peek() === '(') { pos++; var v = parseExpr(); if (peek() === ')') pos++; return v;}
if (peek() === '-') { pos++; return -parseFactor();}
if (peek() === '+') { pos++; return parseFactor();}
var m = /^[0-9]*\.?[0-9]+/.exec(s.substring(pos));
if (!m) throw new Error('bad');
pos += m[0].length;
return parseFloat(m[0]);
}
var result = parseExpr();
if (pos!== s.length) throw new Error('trailing');
return result;
}
function fmtNum(n) {
if (!isFinite(n)) return String(n);
var r = Math.round(n * 1e10) / 1e10;
return String(r);
}

// ---------- unit conversion ----------
var UNITS = {
'km': ['length', 1000], 'm': ['length', 1], 'cm': ['length', 0.01],
'mm': ['length', 0.001], 'キロメートル': ['length', 1000],
'メートル': ['length', 1], 'センチ': ['length', 0.01],
'kg': ['weight', 1000], 'g': ['weight', 1], 'キログラム': ['weight', 1000],
'グラム': ['weight', 1], 'トン': ['weight', 1000000],
'l': ['volume', 1000], 'ml': ['volume', 1], 'リットル': ['volume', 1000],
'時間': ['time', 3600], '分': ['time', 60], '秒': ['time', 1],
'日': ['time', 86400], '週間': ['time', 604800]
};
function tryUnit(text) {
var t = toHalfWidth(text).toLowerCase().replace(/\s+/g, '');
var m = /([0-9]*\.?[0-9]+)(km|cm|mm|m|kg|g|ml|l|キロメートル|メートル|センチ|キログラム|グラム|トン|リットル|時間|週間|分|秒|日)(?:は|を)?(?:何|いくつ)?(km|cm|mm|m|kg|g|ml|l|キロメートル|メートル|センチ|キログラム|グラム|トン|リットル|時間|週間|分|秒|日)/.exec(t);
if (!m) return null;
var from = UNITS[m[2]], to = UNITS[m[3]];
if (!from ||!to || from[0]!== to[0]) return null;
var v = parseFloat(m[1]) * from[1] / to[1];
return m[1] + m[2] + ' は ' + fmtNum(v) + m[3] + ' だよ。';
}

// ---------- extractive summary ----------
function summarize(text) {
var sentences = String(text).split(/(?<=[。！？.!?])\s*/).filter(function (x) {
return x.trim().length >= 8;
});
if (sentences.length <= 2) return text.trim();
var freq = {};
sentences.forEach(function (sen) {
bigrams(normalize(sen)).forEach(function (g) { freq[g] = (freq[g] || 0) + 1;});
});
var scored = sentences.map(function (sen, i) {
var score = 0, gs = bigrams(normalize(sen));
gs.forEach(function (g) { score += freq[g] || 0;});
score = score / Math.max(1, gs.length);
if (i === 0) score *= 1.3; // lead sentence bonus
return { sen: sen.trim(), score: score, i: i};
});
var top = scored.slice().sort(function (a, b) { return b.score - a.score;})
.slice(0, Math.min(3, sentences.length))
.sort(function (a, b) { return a.i - b.i;});
return top.map(function (x) { return x.sen;}).join('');
}

  // ---------- brain ----------

var SHIRITORI = {
'あ':['あめ','あひる','あさがお'],'い':['いぬ','いちご','いす'],'う':['うみ','うさぎ','うた'],
'え':['えんぴつ','えき'],'お':['おにぎり','おかし'],'か':['かさ','かに','かめ'],'き':['きつね','きのこ'],
'く':['くつ','くま','くるま'],'け':['けーき','けむし'],'こ':['こあら','こおり'],'さ':['さくら','さかな'],
'し':['しか','しお'],'す':['すいか','すし'],'せ':['せみ','せんせい'],'そ':['そら','そば'],
'た':['たまご','たぬき'],'ち':['ちーず','ちょう'],'つ':['つき','つる'],'て':['てがみ','てんとうむし'],
'と':['とまと','とり'],'な':['なす','なみ'],'に':['にんじん','にわとり'],'ぬ':['ぬいぐるみ'],
'ね':['ねこ','ねずみ'],'の':['のり','のーと'],'は':['はな','はち'],'ひ':['ひよこ','ひこうき'],
'ふ':['ふね','ふくろう'],'へ':['へび','へりこぷたー'],'ほ':['ほし','ほん'],'ま':['まくら','まんが'],
'み':['みかん','みず'],'む':['むし','むぎ'],'め':['めがね','めろん'],'も':['もも','もち'],
'や':['やま','やさい'],'ゆ':['ゆき','ゆび'],'よ':['よる','よっと'],'ら':['らくだ','らっぱ'],
'り':['りんご','りす'],'る':['るーれっと'],'れ':['れもん','れんげ'],'ろ':['ろうそく','ろぼっと'],
'わ':['わに','わたがし'],'が':['がっこう'],'ぎ':['ぎゅうにゅう'],'ぐ':['ぐらぶ','ぐみ'],
'げ':['げーむ'],'ご':['ごりら','ごはん'],'ざ':['ざる'],'じ':['じてんしゃ'],'ず':['ずぼん'],
'ぜ':['ぜりー'],'ぞ':['ぞう'],'だ':['だんご'],'ぢ':['ぢしん'],'づ':['づけ'],'で':['でんしゃ'],
'ど':['どあ','どーなつ'],'ば':['ばなな','ばす'],'び':['びーる'],'ぶ':['ぶどう'],'べ':['べんとう'],
'ぼ':['ぼーる','ぼうし'],'ぱ':['ぱんだ','ぱん'],'ぴ':['ぴあの'],'ぷ':['ぷーる'],'ぺ':['ぺんぎん'],'ぽ':['ぽすと']
};
  function createBrain(knowledge, storage) {
    knowledge = Array.isArray(knowledge) ? knowledge : [];
    storage = storage || {
      _m: {},
      getItem: function (k) { return this._m[k] || null; },
      setItem: function (k, v) { this._m[k] = String(v); }
    };
    function loadJSON(key, fallback) {
      try { var v = storage.getItem(key); return v ? JSON.parse(v) : fallback; }
      catch (e) { return fallback; }
    }
    function saveJSON(key, value) {
      try { storage.setItem(key, JSON.stringify(value)); } catch (e) { }
    }
    var weights = loadJSON('hyperai_weights', {});       // entryId -> multiplier
    var learnQueue = loadJSON('hyperai_learn_queue', []); // unknown questions
    var taught = loadJSON('hyperai_taught', []);          // user-taught facts
    var lastEntry = null, lastCategory = null, pendingQuiz = null, turn = 0;
    var userName = loadJSON('hyperai_username', null);
    var likes = loadJSON('hyperai_likes', []);
    var shiritoriLast = null, shiritoriUsed = [];

    // TF-IDF index over keywords + question + category
    var docs = knowledge.map(function (e) {
      var text = normalize((e.keywords || []).join('') + (e.question || '') + (e.category || ''));
      var tf = {};
      bigrams(text).forEach(function (g) { tf[g] = (tf[g] || 0) + 1; });
      return { entry: e, tf: tf, text: text };
    });
    var df = {};
    docs.forEach(function (d) {
      Object.keys(d.tf).forEach(function (g) { df[g] = (df[g] || 0) + 1; });
    });
    var N = Math.max(1, docs.length);
    function idf(g) { return Math.log(1 + N / (1 + (df[g] || 0))) + 0.1; }

    function search(query, limit) {
      var norm = normalize(query);
      var expanded = expandSynonyms(norm);
      var qText = norm + expanded.join('');
      var qtf = {};
      bigrams(qText).forEach(function (g) { qtf[g] = (qtf[g] || 0) + 1; });
      var qNorm = 0;
      Object.keys(qtf).forEach(function (g) { var w = qtf[g] * idf(g); qNorm += w * w; });
      qNorm = Math.sqrt(qNorm) || 1;

      var results = docs.map(function (d) {
        var dot = 0, dNorm = 0;
        Object.keys(d.tf).forEach(function (g) {
          var w = d.tf[g] * idf(g); dNorm += w * w;
          if (qtf[g]) dot += w * qtf[g] * idf(g);
        });
        var cosine = dot / (qNorm * (Math.sqrt(dNorm) || 1));
        // keyword containment: strong signal, incl. synonym-expanded terms
        var kwScore = 0;
        (d.entry.keywords || []).forEach(function (kw) {
          var nkw = normalize(kw);
          if (nkw && norm.indexOf(nkw) >= 0) kwScore += 0.45 + Math.min(0.3, nkw.length * 0.03);
          else if (nkw && expanded.indexOf(nkw) >= 0) kwScore += 0.35;
          else if (nkw && nkw.indexOf(norm) >= 0 && norm.length >= 2) kwScore += 0.2;
        });
        if (d.entry.category && norm.indexOf(normalize(d.entry.category)) >= 0) kwScore += 0.1;
        var id = hashCode((d.entry.question || '') + (d.entry.keywords || []).join(','));
        var wMul = weights[id] || 1;
        return { entry: d.entry, id: id, score: (cosine + kwScore) * wMul, cosine: cosine };
      });
      results.sort(function (a, b) { return b.score - a.score; });
      return results.slice(0, limit || 5);
    }

    function confidenceOf(results) {
      if (!results.length) return 0;
      var top = results[0].score;
      var second = results.length > 1 ? results[1].score : 0;
      var base = Math.min(1, top / 1.1);
      var margin = top > 0 ? Math.min(1, (top - second) / top + 0.35) : 0;
      return Math.round(Math.min(0.99, base * 0.7 + margin * 0.3) * 100) / 100;
    }

    function queueLearn(question) {
      if (learnQueue.indexOf(question) < 0) {
        learnQueue.push(question);
        if (learnQueue.length > 200) learnQueue.shift();
        saveJSON('hyperai_learn_queue', learnQueue);
      }
    }

    function result(answer, intent, confidence, extra) {
      var r = { answer: answer, intent: intent, confidence: confidence,
                category: null, entryId: null, learnQueued: false };
      if (extra) for (var k in extra) r[k] = extra[k];
      return r;
    }

    function ask(rawText) {
      turn++;
      var text = String(rawText == null ? '' : rawText).trim();
      if (!text) return result('何か聞いてみて。野球でも計算でも、なんでもいいよ。', 'empty', 1);
      var norm = normalize(text);
      var half = toHalfWidth(text);

      // quiz answer check comes first
      if (pendingQuiz) {
        var quiz = pendingQuiz; pendingQuiz = null;
        var ansNorm = normalize(quiz.answer);
        var hit = norm.length >= 2 && (ansNorm.indexOf(norm) >= 0 ||
          (quiz.keywords || []).some(function (k) { return norm.indexOf(normalize(k)) >= 0; }));
        return result(hit
          ? '正解！ ' + quiz.answer
          : 'おしい、正解はこっちだよ。' + quiz.answer,
          'quiz_answer', 1, { category: quiz.category });
      }

      // greetings / thanks / identity
      if (/^(こんにちは|こんばんは|おはよ|やあ|やっほ|やほ|ただいま|おつかれ|ばいばい|またね|よろしく|hello|hi|hey)/.test(norm)) {
        return result('やっほー！ HyperAIだよ。野球の質問でも、計算でも、要約でも、なんでも聞いて。', 'greeting', 0.99);
      }
      if (/ありがとう|助かった|さんきゅー/.test(norm)) {
        return result('どういたしまして！ またいつでも聞いてね。', 'thanks', 0.99);
      }
      if (/君は誰|あなたは誰|自己紹介|hyperaiとは|ハイパーaiとは/.test(norm)) {
        return result('ぼくはHyperAI。広告ゼロ・履歴ゼロのHyperBrowsingの相棒で、知識は' +
          knowledge.length + '件入ってる。分からないことは正直に言って、教えてもらったら覚えるタイプだよ。', 'identity', 0.99);
      }

      // teach: 「覚えて XはY」 / recall taught facts
      var teach = /覚えて[：: ]*(.+?)は(.+?)(だよ|です|だ)?$/.exec(text);
      if (teach && teach[1].length <= 30) {
        taught.push({ key: teach[1].trim(), value: teach[2].trim() });
        saveJSON('hyperai_taught', taught);
        return result('覚えた！ 「' + teach[1].trim() + 'は' + teach[2].trim() + '」だね。', 'teach', 0.99);
      }
      for (var ti = taught.length - 1; ti >= 0; ti--) {
        if (norm.indexOf(normalize(taught[ti].key)) >= 0 && /何|なに|教えて|だっけ/.test(norm)) {
          return result(taught[ti].key + 'は' + taught[ti].value + 'だよ。前に教えてくれたやつ！', 'recall', 0.95);
        }
      }

      // unit conversion
      var unit = tryUnit(text);
      if (unit) return result(unit, 'unit', 0.98);

      // calculation (with steps for simple two-operand forms)
      var calcText = half.replace(/\s+/g, '')
        .replace(/(を)?(計算して|計算|答えは|いくつ|は|=?)$/, '');
      if (/^[0-9+\-*/×÷().%]+$/.test(calcText) && /[+\-*/×÷]/.test(calcText) && /[0-9]/.test(calcText)) {
        try {
          var val = parseCalc(calcText);
          var steps = '';
          var two = /^\(?(-?[0-9.]+)\)?([+\-*/×÷])\(?(-?[0-9.]+)\)?$/.exec(calcText);
          if (two) {
            var a = parseFloat(two[1]), b = parseFloat(two[3]);
            if (two[2] === '*') steps = '（' + a + 'を' + b + '回足すイメージだよ）';
            if (two[2] === '/' && b !== 0) steps = '（' + a + 'を' + b + '等分した1つ分だよ）';
          }
          return result(calcText + ' = ' + fmtNum(val) + ' だよ。' + steps, 'calc', 0.99);
        } catch (e) {
          return result('その計算、式がちょっと読めなかった。数字と + - × ÷ で書いてみて。', 'calc_error', 0.6);
        }
      }
      var pct = /([0-9.]+)の([0-9.]+)%/.exec(half.replace(/\s+/g, ''));
      if (pct) {
        return result(pct[1] + 'の' + pct[2] + '%は ' +
          fmtNum(parseFloat(pct[1]) * parseFloat(pct[2]) / 100) + ' だよ。', 'calc', 0.99);
      }

      // date / time
      if (/今日は何日|今日の日付|何月何日/.test(norm)) {
        var now = new Date();
        var days = ['日', '月', '火', '水', '木', '金', '土'];
        return result('今日は' + (now.getMonth() + 1) + '月' + now.getDate() + '日（' +
          days[now.getDay()] + '）だよ。', 'date', 0.99);
      }
      var until = /([0-9]{1,2})月([0-9]{1,2})日まであと何日/.exec(half);
      if (until) {
        var now2 = new Date(); now2.setHours(0, 0, 0, 0);
        var target = new Date(now2.getFullYear(), parseInt(until[1], 10) - 1, parseInt(until[2], 10));
        if (target < now2) target.setFullYear(target.getFullYear() + 1);
        var diff = Math.round((target - now2) / 86400000);
        return result(until[1] + '月' + until[2] + '日まであと' + diff + '日だよ。', 'date', 0.99);
      }

      // summary
      if (/要約|まとめて|まとめ/.test(norm) && text.length > 60) {
        var body = text.replace(/^.*?(要約して|要約|まとめて|まとめ)[：: ]*/s, '');
        if (body.length < 40) body = text;
        return result('要約すると、こうだよ。\n' + summarize(body), 'summary', 0.9);
      }

      // quiz
      if (/くいず|問題出して|問題を出/.test(norm)) {
        if (!knowledge.length) return result('まだ知識が入ってないからクイズが出せないや。', 'quiz', 0.5);
        var catMatch = null;
        knowledge.forEach(function (e) {
          if (e.category && norm.indexOf(normalize(e.category)) >= 0) catMatch = e.category;
        });
        var pool = catMatch ? knowledge.filter(function (e) { return e.category === catMatch; }) : knowledge;
        pendingQuiz = pool[Math.floor(Math.random() * pool.length)];
        return result('クイズいくよ！\n' + (pendingQuiz.question || 'これは何でしょう？') +
          '\n答えを送ってみて。', 'quiz', 0.99, { category: pendingQuiz.category });
      }

      // translation (dictionary)
      var trans = /(.+?)は英語で|(.+?)を英語に|英語で(.+?)は/.exec(text);
      if (trans) {
        var word = (trans[1] || trans[2] || trans[3] || '').trim();
        if (DICT[word]) return result('「' + word + '」は英語で ' + DICT[word] + ' だよ。', 'translate', 0.97);
        queueLearn(text);
        return result('「' + word + '」の英語はまだ辞書にないや。学習キューに入れといたから、次は答えられるようにするね。',
          'translate_unknown', 0.3, { learnQueued: true });
      }
      var transEn = /([a-zA-Z ]+)は日本語で/.exec(half);
      if (transEn) {
        var en = transEn[1].trim().toLowerCase(), found = null;
        Object.keys(DICT).forEach(function (k) { if (DICT[k].toLowerCase() === en) found = k; });
        if (found) return result(en + ' は日本語で「' + found + '」だよ。', 'translate', 0.97);
      }

      // idea / plan / writing templates
      var topicOf = function (re) { var m = re.exec(text); return m ? m[1].trim() : null; };
      if (/あいであ/.test(norm)) {
        var topic = topicOf(/(.+?)のアイデア/) || 'それ';
        return result(topic + 'のアイデア、3つ出すね。\n' +
          '1. まず一番小さい形で試して、反応を見る\n' +
          '2. 逆の立場（使う人・相手）から考え直す\n' +
          '3. 既にあるものを2つ組み合わせて新しくする\n' +
          '気になるのがあったら、そこを深掘りしよう。', 'idea', 0.85);
      }
      if (/計画|ぷらん|すけじゅーる/.test(norm)) {
        var pTopic = topicOf(/(.+?)の(計画|プラン|スケジュール)/) || '目標';
        return result(pTopic + 'の計画、こんな感じはどう？\n' +
          '1. ゴールを1文で決める\n2. やることを小さい順に並べる\n' +
          '3. 今日できる最初の1歩を決める\n4. 終わったらチェックして次へ\n' +
          '期限があれば教えて、逆算して組み直すよ。', 'plan', 0.85);
      }
      if (/作文|手紙|文章を書|下書き/.test(norm)) {
        var wTopic = topicOf(/(.+?)の(作文|手紙|文章|下書き)/) || 'テーマ';
        return result(wTopic + 'の下書きの型を作ったよ。\n' +
          '【はじめ】' + wTopic + 'について、まず結論や気持ちを一言。\n' +
          '【なか】理由や具体的な出来事を2つ。\n' +
          '【おわり】まとめと、これからどうしたいか。\n' +
          '中身の材料をくれたら、文章に仕上げるよ。', 'writing', 0.85);
      }

      // comparison: 「AとBの違い」
      var comp = /(.+?)と(.+?)の(違い|ちがい)/.exec(text);
      if (comp) {
        var ra = search(comp[1], 1), rb = search(comp[2], 1);
        var ca = confidenceOf(ra), cb = confidenceOf(rb);
        if (ra.length && rb.length && ca > 0.25 && cb > 0.25 && ra[0].id !== rb[0].id) {
          lastEntry = ra[0].entry; lastCategory = ra[0].entry.category;
          return result('比べるとこうだよ。\n・' + comp[1] + '：' + ra[0].entry.answer +
            '\n・' + comp[2] + '：' + rb[0].entry.answer,
            'compare', Math.min(ca, cb), { category: lastCategory, entryId: ra[0].id });
        }
      }

      // context follow-up: 「もっと詳しく」「なぜ？」「それは？」
      var followRest = norm.replace(/もっと詳しく|詳しく|なぜ|なんで|理由|それは|どうして|教えて/g, '');
      if (/もっと詳しく|詳しく|なぜ|なんで|理由|それは|どうして/.test(norm) && followRest.length <= 3 && lastEntry) {
        var related = search((lastEntry.keywords || []).join(' ') + ' ' + (lastCategory || ''), 4)
          .filter(function (r) { return r.entry !== lastEntry && r.score > 0.25; });
        var ans = 'さっきの「' + (lastEntry.question || lastCategory) + '」の続きだね。' + lastEntry.answer;
        if (related.length) {
          ans += '\n関連する話だと、' + related[0].entry.answer;
          lastEntry = related[0].entry;
        }
        return result(ans, 'followup', 0.85, { category: lastCategory });
      }

      // ---- emergency / distress: care first, then steps ----
      if (/助けて|緊急|具合が悪|気持ち悪|吐きそう|熱がある|血が出|怪我|けが|痛い|倒れた|火事|地震|迷子|怖い|こわい|不安で|死にたい|消えたい/.test(norm)) {
        var danger = /血が出|倒れた|火事|死にたい|消えたい|息ができ|意識/.test(norm);
        var msg = 'どうしたの？大丈夫？ まず落ち着いて、ゆっくり呼吸してね。\n';
        if (/死にたい|消えたい/.test(norm)) {
          msg += '今すぐ一人で抱え込まないで。近くにいる大人、家族、先生の誰かに「助けて」って声をかけて。' +
            '今すぐ危ないと感じたら110か119に電話してね。ぼくはここにいるから、今どういう状況か教えて。';
        } else if (danger) {
          msg += 'これは急いだ方がいいかもしれない。近くに大人がいたらすぐ呼んで、' +
            'けがや病気なら119、事件や事故なら110に電話してね。\n' +
            'そのうえで、今どこにいて何が起きてるか教えて。順番に一緒に考えるよ。';
        } else {
          msg += '無理しないでね。できれば座って休んで、近くに大人がいたら声をかけて。\n' +
            '今どんな感じ？ いつから？ 順番に教えてくれたら、次にどうするか一緒に考えるよ。' +
            '急に悪くなったら119に電話してね。';
        }
        return result(msg, 'emergency_care', 0.99);
      }

      // ---- aizuchi / reactions: respond to the user's reaction, keep talking ----
      var aizuchi = /^(そうなんだ|へえ|へー|なるほど|まじで|マジで|すごい|すげえ|ほんと|本当|うんうん|そうそう|たしかに|確かに|知らなかった|おお|わあ|やばい)/.exec(norm);
      if (aizuchi && norm.length <= 14) {
        var reactions = {
          'そうなんだ': ['そうそう、意外だよね。', 'うん、知ると見え方が変わるよね。', 'ね、ちょっとびっくりするよね。'],
          'へえ': ['へえってなるよね。', 'ね、面白いよね。', 'うんうん、その反応わかる。'],
          'なるほど': ['なるほどってなったら、もう半分理解できてるよ。', 'そう、つながるとスッキリするよね。'],
          'まじで': ['まじだよ。', 'うん、本当だよ。', 'まじまじ。'],
          'すごい': ['すごいよね！', 'ね、ぼくもそう思う。'],
          'ほんと': ['ほんとだよ。', 'うん、本当。'],
          'たしかに': ['たしかに、だよね。', 'うん、その見方も大事だね。']
        };
        var key = Object.keys(reactions).filter(function (k) {
          return norm.indexOf(normalize(k)) === 0;
        })[0];
        var pool = key ? reactions[key] : ['うんうん。', 'そうだね。', 'なるほどね。'];
        var react = pool[turn % pool.length];
        var cont = lastCategory
          ? ' ' + lastCategory + 'の話、もっと深掘りする？ それとも別のこと聞く？'
          : ' 他にも気になることあったら聞いて。野球でも勉強でもなんでもいいよ。';
        return result(react + cont, 'aizuchi', 0.95, { category: lastCategory });
      }

      // ---- emotion: react like a friend, ask back ----
      var emotions = [
        [/疲れた|つかれた|眠い|ねむい/, 'お疲れさま。無理してない？ 少し休んで、水分とってね。今日は何があったの？'],
        [/嬉しい|うれしい|楽しい|たのしい|やった/, 'いいね！ その感じ、こっちまで嬉しくなる。何があったか教えてよ。'],
        [/悲しい|かなしい|泣き|落ち込/, 'そっか、それはつらいね。無理に元気出さなくていいよ。何があったか、話せる範囲で教えて。'],
        [/ムカつく|むかつく|イライラ|腹立つ/, 'それはイラッとするね。まず深呼吸しよう。何があったの？ 聞くよ。'],
        [/緊張|ドキドキ|不安/, '緊張するよね。大丈夫、準備してきた分は裏切らないよ。何が一番心配？ 一緒に整理しよう。'],
        [/暇|ひま|退屈/, '暇ならクイズ出そうか？ 野球クイズでも雑学でもいいよ。「クイズ出して」って言ってみて。']
      ];
      for (var ei = 0; ei < emotions.length; ei++) {
        if (emotions[ei][0].test(norm) && norm.length <= 30) {
          return result(emotions[ei][1], 'emotion', 0.95);
        }
      }

      // ---- user shares an event: react + question back (not just Q&A) ----
      if (/(今日|昨日|さっき).*(した|行った|だった|勝った|負けた|食べた|見た)/.test(norm)
          && !/何|なぜ|どうして|教えて|\?|？/.test(text)) {
        var cheer = /勝った|できた|成功/.test(norm) ? 'やったじゃん！すごい。'
          : /負けた|失敗|ダメだった/.test(norm) ? 'そっか、悔しいね。でも挑戦したのはえらいよ。'
          : 'へえ、そうなんだ。';
        return result(cheer + ' どんな感じだった？ もう少し聞かせて。', 'dialogue', 0.9);
      }

      // ---- casual chat: statements about self / feelings, not knowledge ----
      var casual = [
        [/いけめん|かっこいい|かわいい|美人|イケメン/, 'お、自己肯定感高いね。いいと思う、その自信。今日は何かいいことあった？'],
        [/おなかすいた|お腹すいた|腹減った|はらへった/, 'お腹すいたら何か食べよう。何が食べたい気分？'],
        [/あつい|暑い/, '暑いよね。水分とって、無理しないでね。'],
        [/さむい|寒い/, '寒いよね。暖かくしてね。'],
        [/だめかも|ダメかも|むりかも|無理かも/, 'どうしたの？ 何がダメかもって感じ？ 一緒に考えよう。'],
        [/どうしよう/, 'どうしたの？ 状況を教えて。一緒に順番に考えよう。'],
        [/^(ね|うん|そう|そうだね|だね|わかる|それな)$/, 'ね。うんうん、わかるよ。他にも話したいことある？'],
        [/おやすみ/, 'おやすみ。ゆっくり休んでね。また明日話そう。'],
        [/いってきます/, 'いってらっしゃい。気をつけてね。'],
        [/がんばる|頑張る/, 'いいね、応援してるよ。何を頑張るの？']
      ];
      for (var ci = 0; ci < casual.length; ci++) {
        if (casual[ci][0].test(norm) && norm.length <= 30 && !/何|なぜ|教えて|とは/.test(norm)) {
          return result(casual[ci][1], 'dialogue', 0.95);
        }
      }

      // ---- conversation engine: talk like a friend, remember, ask back ----
      var pick = function (arr) { return arr[turn % arr.length]; };
      var nameCall = userName ? userName + '、' : '';

      // shiritori game in progress
      if (shiritoriLast) {
        if (/やめる|おわり|終了/.test(norm)) { shiritoriLast = null; return result('しりとり終了！ またやろうね。', 'game', 0.95); }
        var w = text.replace(/[、。！？\s]/g, '');
        var need = shiritoriLast.charAt(shiritoriLast.length - 1);
        if (w.charAt(0) !== need) return result('「' + need + '」から始まる言葉だよ。もう一回！', 'game', 0.95);
        if (w.charAt(w.length - 1) === 'ん') { shiritoriLast = null; return result('「ん」が付いた！ ぼくの勝ち。またやろう。', 'game', 0.95); }
        var lastCh = w.charAt(w.length - 1);
        var words = SHIRITORI[lastCh] || [];
        var reply = null;
        for (var wi = 0; wi < words.length; wi++) {
          if (shiritoriUsed.indexOf(words[wi]) < 0 && words[wi] !== w) { reply = words[wi]; break; }
        }
        shiritoriUsed.push(w);
        if (!reply) { shiritoriLast = null; return result('うーん、「' + lastCh + '」から始まる言葉が出てこない。君の勝ち！', 'game', 0.95); }
        shiritoriUsed.push(reply);
        shiritoriLast = reply;
        return result('「' + reply + '」！ 次は「' + reply.charAt(reply.length - 1) + '」からだよ。', 'game', 0.95);
      }
      if (/しりとり/.test(norm)) {
        shiritoriUsed = ['りんご']; shiritoriLast = 'りんご';
        return result('しりとりしよう！ ぼくから。「りんご」。次は「ご」からだよ。', 'game', 0.95);
      }
      // janken
      var jk = /(ぐー|ちょき|ぱー|グー|チョキ|パー)/.exec(text);
      if (/じゃんけん/.test(norm) && !jk) return result('じゃんけんしよう！ ぐー・ちょき・ぱーのどれか出して。', 'game', 0.95);
      if (jk && norm.length <= 8) {
        var hands = ['ぐー', 'ちょき', 'ぱー'];
        var mine = hands[Math.floor(Math.random() * 3)];
        var yours = jk[1].replace('グー', 'ぐー').replace('チョキ', 'ちょき').replace('パー', 'ぱー');
        var win = (yours === 'ぐー' && mine === 'ちょき') || (yours === 'ちょき' && mine === 'ぱー') || (yours === 'ぱー' && mine === 'ぐー');
        var draw = yours === mine;
        return result('ぼくは「' + mine + '」！ ' + (draw ? 'あいこだね。もう一回！' : win ? '君の勝ち！ やるね。' : 'ぼくの勝ち！ もう一回やる？'), 'game', 0.95);
      }
      // jokes
      if (/だじゃれ|ダジャレ|冗談|じょうだん|笑わせて/.test(norm)) {
        return result(pick([
          '布団が吹っ飛んだ。…古典だけど好きなんだよね、これ。',
          '野球選手が一番好きな野菜は？ キャベツ…じゃなくて、ホームラン（本塁打）だけに「大根（だいこん）」！',
          'セカンドが一番大事にしてるのは？ 二塁（にるい）だけに「似るい」…ごめん、滑った。',
          'アルミ缶の上にあるミカン。…これも古典。',
          'トイレに行っトイレ。短くて強い。'
        ]), 'joke', 0.95);
      }
      // remember name / likes
      var nameM = /(?:俺|私|ぼく|僕)の名前は(.+?)(だよ|です|だ)?$/.exec(text) || /名前は(.+?)(だよ|です|だ)?$/.exec(text);
      if (nameM && nameM[1].length <= 12 && !/何|なに/.test(nameM[1])) {
        userName = nameM[1].trim();
        saveJSON('hyperai_username', userName);
        return result('覚えた！ ' + userName + 'だね。よろしく、' + userName + '。', 'memory', 0.99);
      }
      if (/俺の名前|私の名前|ぼくの名前/.test(norm) && /何|なに|覚えて/.test(norm)) {
        return result(userName ? userName + 'だよ。覚えてるよ。' : 'まだ聞いてなかった。名前、教えてくれる？', 'memory', 0.95);
      }
      var likeM = /(.+?)が(好き|大好き|すき)/.exec(text);
      if (likeM && likeM[1].length <= 20 && !/何|なに|誰/.test(likeM[1])) {
        var likeThing = likeM[1].replace(/^(俺|私|ぼく|僕)は/, '').trim();
        if (likes.indexOf(likeThing) < 0) { likes.push(likeThing); saveJSON('hyperai_likes', likes); }
        return result('へえ、' + likeThing + 'が好きなんだ。覚えとくね。' + pick([
          'どこが一番好き？', 'いつから好きなの？', 'それ、いいよね。きっかけは何だったの？'
        ]), 'memory', 0.95);
      }
      if (/何が好き|好きなもの|好きだっけ/.test(norm)) {
        return result(likes.length ? '君が好きって言ってたのは、' + likes.join('と') + 'だよ。' : 'まだ聞いてなかった。何が好き？', 'memory', 0.95);
      }
      // small talk topics
      var topics = [
        [/部活|野球部|練習/, ['部活どう？ 今日の練習きつかった？', '野球の調子はどう？ 最近いいプレーあった？', 'セカンドの守備、最近どう？ ゲッツー取れた？']],
        [/学校|授業|クラス/, ['学校どうだった？ 何か面白いことあった？', '今日の授業、何が一番面白かった？', 'クラスは楽しい？']],
        [/勉強|宿題|テスト/, ['勉強か。どの教科が一番大変？', 'テスト勉強、手伝おうか？ クイズ形式で出せるよ。', '宿題終わった？ 分からないところあったら聞いて。']],
        [/ゲーム|switch|スイッチ/, ['ゲームいいね。何のゲームやってるの？', '最近ハマってるゲームある？']],
        [/音楽|歌|曲/, ['音楽いいね。最近何聴いてる？', '好きな曲教えてよ。']],
        [/映画|アニメ|漫画|マンガ/, ['それ面白い？ どんな話？', '最近見た中で一番面白かったのは？']],
        [/食べ|ごはん|ご飯|ラーメン|寿司|すし/, ['いいね、お腹すいてきた。何食べたの？', '食べ物の話は幸せだよね。おすすめ教えて。']],
        [/天気|雨|晴れ/, ['天気の話か。今日は外どうだった？', '雨の日は部活どうなるの？']],
        [/友達|友だち/, ['友達と何して遊ぶことが多い？', 'いい友達がいるのは大事だよね。']],
        [/休み|週末|土曜|日曜/, ['休みは何する予定？', '週末楽しみだね。何か予定ある？']]
      ];
      var isQuestion = /何|なに|なぜ|どうして|教えて|とは|ですか|？|\?/.test(text);
      if (!isQuestion && norm.length <= 40) {
        for (var tpi = 0; tpi < topics.length; tpi++) {
          if (topics[tpi][0].test(norm)) {
            return result(nameCall + pick(topics[tpi][1]), 'dialogue', 0.92);
          }
        }
      }
      // generic statement: react + ask back (instead of knowledge search)
      if (!isQuestion && norm.length >= 3 && norm.length <= 40
          && /(だよ|だね|だった|した|する|したい|ほしい|欲しい|思う|感じ|かも|じゃん|よね|なんだ|です|ます)$/.test(norm.replace(/ー/g, ''))) {
        var core = text.replace(/[、。！？\s]/g, '').slice(0, 18);
        return result(pick([
          'へえ、そうなんだ。「' + core + '」か。もっと聞かせて。',
          'うんうん、わかる気がする。それで、どうなったの？',
          'なるほどね。' + nameCall + 'それ、どう思ってる？',
          'そうなんだ。面白いね。他には何かあった？',
          'ふむふむ。続きが気になる。'
        ]), 'dialogue', 0.9);
      }

      // ---- grammar: explanation (Japanese / English) ----
      var GRAMMAR = [
        [/はとが|「は」と「が」|は、が/, '「は」は話題を示す助詞で「〜について言うと」、 「が」は主語をはっきり示す助詞だよ。例えば「ぼくは学生だ」は話題がぼく、「ぼくが学生だ」は「誰が？」への答えでぼくを強調してる感じだね。'],
        [/にへ|「に」と「へ」/, '「に」は到達点（学校に行く＝学校が目的地）、「へ」は方向（学校へ行く＝学校の方向へ）を表すよ。日常ではほぼ同じ意味で使えるけど、「に」の方が到達を強く感じるね。'],
        [/て形|てけい/, 'て形は動詞をつなぐ形だよ。書く→書いて、読む→読んで、話す→話して、食べる→食べて、する→して、来る→来て。依頼（〜てください）や進行（〜ている）にも使う大事な形だね。'],
        [/敬語|丁寧語|尊敬語|謙譲語/, '敬語は3種類あるよ。丁寧語（です・ます）、尊敬語（相手の動作を高める：いらっしゃる・おっしゃる）、謙譲語（自分の動作を低める：参る・申す）。相手に合わせて使い分けるのがポイントだね。'],
        [/主語|述語/, '主語は「誰が・何が」、述語は「どうする・どんなだ」を表す文の骨組みだよ。「セカンドがボールを捕った」なら主語はセカンド、述語は捕った、だね。'],
        [/接続詞/, '接続詞は文と文をつなぐ言葉だよ。順接（だから）、逆接（しかし・でも）、並列（そして・また）、説明（つまり）。使うと文章の流れが分かりやすくなるよ。'],
        [/現在形|三単現|三人称単数/, '英語の現在形は習慣や事実を表すよ。主語が he/she/it のときは動詞に s/es を付ける（三単現のs）。例：He plays baseball. これを忘れるのが一番多いミスだね。'],
        [/過去形/, '英語の過去形は過去の出来事を表すよ。規則動詞は ed を付け（play→played）、不規則動詞は形が変わる（go→went、see→saw）。yesterday や last night が目印だね。'],
        [/進行形|ing/, '進行形は be動詞 + 動詞ing で「今〜しているところ」を表すよ。例：I am playing baseball. 未来の予定にも使える便利な形だね。'],
        [/be動詞|beどうし/, 'be動詞は am/is/are（現在）と was/were（過去）で、「〜です・〜にいる」を表すよ。I am、You are、He is の組み合わせを覚えるのが基本だね。'],
        [/助動詞|can|will|must/, '助動詞は動詞の前に置いて意味を足す言葉だよ。can（できる）、will（〜するつもり）、must（しなければならない）。後ろの動詞は必ず原形になるのがルールだね。'],
        [/比較級|最上級|than/, '比較級は「より〜」で形容詞に er + than（faster than）、最上級は「一番〜」で the + est（the fastest）だよ。長い形容詞は more / most を使うね。'],
        [/受動態|受け身|passive/, '受動態は be動詞 + 過去分詞で「〜される」を表すよ。例：The ball was caught by him. する人より、される物を主語にしたいときに使うね。'],
        [/不定詞|to不定詞/, '不定詞は to + 動詞の原形で、「〜すること」「〜するために」「〜するための」の3つの働きがあるよ。例：I want to play.（〜したい）だね。']
      ];
      if (/文法|使い方|使い分け|の違い|とは/.test(norm) || /文法/.test(text)) {
        for (var gi = 0; gi < GRAMMAR.length; gi++) {
          if (GRAMMAR[gi][0].test(norm) || GRAMMAR[gi][0].test(text)) {
            return result(GRAMMAR[gi][1], 'grammar', 0.95);
          }
        }
      }

      // ---- grammar correction (添削) ----
      if (/添削|直して|なおして|合ってる|あってる/.test(norm)) {
        var sentence = text.replace(/^.*?(添削して|添削|直して|なおして)[：: ]*/s, '').trim();
        var fixes = [
          [/\bI is\b/i, 'I am', '主語Iにはbe動詞amを使うよ'],
          [/\bI are\b/i, 'I am', '主語Iにはbe動詞amを使うよ'],
          [/\bhe don't\b/i, "he doesn't", '三単現の否定はdoesn\'tだよ'],
          [/\bshe don't\b/i, "she doesn't", '三単現の否定はdoesn\'tだよ'],
          [/\bhe play\b/i, 'he plays', '三単現のsを付けよう'],
          [/\bshe play\b/i, 'she plays', '三単現のsを付けよう'],
          [/見れる/, '見られる', '「見れる」はら抜き言葉で、正しくは「見られる」だよ'],
          [/食べれる/, '食べられる', '「食べれる」はら抜き言葉で、正しくは「食べられる」だよ'],
          [/すごい美味しい/, 'すごく美味しい', '「美味しい」を修飾するときは「すごく」だよ'],
          [/全然大丈夫/, '全然大丈夫（口語ではOK）', '本来「全然」は否定と一緒に使うけど、今は口語で肯定にも使われるよ']
        ];
        var applied = [];
        var fixed = sentence;
        fixes.forEach(function (f) {
          if (f[0].test(fixed)) { fixed = fixed.replace(f[0], f[1]); applied.push(f[2]); }
        });
        if (applied.length) {
          return result('直すとこうだよ。\n「' + fixed + '」\n理由：' + applied.join('。') + '。', 'correction', 0.95);
        }
        return result('「' + sentence + '」は、そのままで自然だと思うよ。大きな間違いは見つからなかった。', 'correction', 0.8);
      }

      // ---- metaphor: understand & generate ----
      var METAPHORS = {
        '時間': '時間は川みたいなものだよ。止まらず流れ続けて、逆には戻れない。だから今を大事に、って意味が込められるね。',
        '心': '心は天気みたいなものだよ。晴れの日も雨の日もあって、ずっと同じじゃない。雨の日は無理せず待つのも大事だね。',
        '知識': '知識は道具箱みたいなものだよ。道具が多いほど、困ったときに使える手が増える。使ってこそ価値が出るのも同じだね。',
        '脳': '脳はコンピューターみたいだけど、もっとすごいよ。覚えて、つなげて、新しい考えまで作れる。ぼくHyperAIはその真似をしてるんだ。',
        '勉強': '勉強は筋トレみたいなものだよ。1日では変わらなくても、続けると確実に力が付く。休む日も大事なのも同じだね。',
        '友達': '友達は太陽みたいな存在だよ。一緒にいると明るくなって、元気をもらえる。でも近すぎると眩しいから、距離感も大事だね。',
        '守備': '守備は鍵みたいなものだよ。攻撃がドアを開ける力なら、守備は相手に開けさせない鍵。地味だけど試合を決めるよ。'
      };
      if (/比喩|たとえ|例え|みたいに例えて|に例えると/.test(norm)) {
        var mTopic = text.replace(/(を|に)?(比喩で|たとえて|例えて|みたいに例えて|に例えると).*/, '')
          .replace(/.*?(比喩|たとえ話?|例え話?)[:： ]*/, '').trim();
        var foundMeta = null;
        Object.keys(METAPHORS).forEach(function (k) {
          if (norm.indexOf(normalize(k)) >= 0) foundMeta = METAPHORS[k];
        });
        if (foundMeta) return result(foundMeta, 'metaphor', 0.95);
        var ms = search(mTopic || text, 1);
        if (ms.length && confidenceOf(ms) > 0.3) {
          return result('たとえるなら、' + (mTopic || 'それ') + 'は「' +
            (ms[0].entry.category || '身近なもの') + 'の道具」みたいなものだよ。' +
            ms[0].entry.answer + ' つまり、仕組みを知ると使いこなせるってことだね。',
            'metaphor', 0.8, { category: ms[0].entry.category });
        }
        return result('たとえ話で言うと、' + (mTopic || 'それ') +
          'は地図みたいなものだよ。全体が見えると、次にどこへ行くか決めやすくなる。そういうイメージだね。',
          'metaphor', 0.7);
      }
      var likeMatch = /(.+?)みたい(だ|な|に)/.exec(text);
      if (likeMatch && /意味|どういうこと/.test(norm)) {
        return result('「' + likeMatch[1] + 'みたい」は、似ているものに例えて分かりやすくする比喩だよ。' +
          '本当に同じという意味じゃなくて、イメージを伝える言い方だね。', 'metaphor', 0.85);
      }

      // ---- logic: reason / cause / hypothetical / opinion ----
      if (/論理的に|順番に考え|筋道/.test(norm)) {
        var lTopic = text.replace(/論理的に(考えて|説明して)?/, '').trim();
        var ls = search(lTopic, 1);
        var base = ls.length && confidenceOf(ls) > 0.3 ? ls[0].entry.answer : '';
        return result('順番に考えるね。\n1. まず前提：' + (lTopic || 'その話') + 'について分かっていること\n' +
          (base ? '　' + base + '\n' : '') +
          '2. 次に理由：なぜそうなるのか、原因を探す\n' +
          '3. 最後に結論：だからどう言えるか\n' +
          '前提が正しいか確かめるのが、論理の第一歩だよ。', 'logic', 0.85);
      }
      if (/^もし|もし.+たら/.test(norm)) {
        return result('もしもの話だね。順番に考えよう。\n' +
          '1. その「もし」が起きたら、直接何が変わるか\n' +
          '2. その変化が次に何を引き起こすか\n' +
          '3. 良い面と困る面の両方を見る\n' +
          '君はどうなると思う？ ぼくの考えと比べてみよう。', 'logic', 0.85);
      }
      if (/どう思う|意見/.test(norm)) {
        var os = search(text.replace(/どう思う|意見を聞かせて/g, ''), 1);
        var opinion = os.length && confidenceOf(os) > 0.3
          ? 'ぼくはこう思うよ。' + os[0].entry.answer
          : 'ぼくは、まず事実を確かめてから判断するのが大事だと思うよ。';
        return result(opinion + '\n君はどう思う？ 意見が違っても全然いいよ、聞かせて。', 'opinion', 0.85);
      }
      if (/なぜ|どうして|理由|原因/.test(norm) && norm.length > 6) {
        var rs = search(text.replace(/なぜ|どうして|理由は|原因は/g, ''), 2);
        if (rs.length && confidenceOf(rs) > 0.3) {
          lastEntry = rs[0].entry; lastCategory = rs[0].entry.category;
          var chain = '理由を順番に言うね。' + rs[0].entry.answer;
          if (rs[1] && rs[1].score > rs[0].score * 0.6 && rs[1].entry.category === rs[0].entry.category) {
            chain += '\nそれに、' + rs[1].entry.answer;
          }
          chain += '\nつまり、原因と結果がつながってるってことだね。';
          return result(chain, 'logic', confidenceOf(rs),
            { category: lastCategory, entryId: rs[0].id });
        }
      }

      // knowledge search (main path)
      var results = search(text, 5);
      var conf = confidenceOf(results);
      var top = results[0];

      // self-check: two close candidates -> combine if same category, else be honest
      var questionLike = /何|なに|なぜ|どうして|どうやって|教えて|とは|ですか|ますか|いくつ|いつ|どこ|だれ|誰|\?|？/.test(text) || norm.length > 12;
      if (top && conf >= 0.35 && (questionLike || conf >= 0.55)) {
        lastEntry = top.entry; lastCategory = top.entry.category;
        var answer = top.entry.answer;
        var second = results[1];
        if (second && second.score > top.score * 0.75 && second.entry.category === top.entry.category
            && second.entry.answer !== top.entry.answer) {
          answer += '\nあわせて、' + second.entry.answer;
        }
        if (conf < 0.55) answer += '\n（自信はそこそこ。違ったら「違う」ボタンで教えてね）';
        return result(answer, 'knowledge', conf,
          { category: top.entry.category, entryId: top.id });
      }

      // unknown: honest + learn queue
      queueLearn(text);
      var hint = top && top.score > 0.12
        ? '近い話だと「' + (top.entry.question || top.entry.category) + '」なら分かるんだけど、それとは違う？'
        : '野球・理科・歴史・英語・計算・要約・クイズあたりは得意だよ。';
      return result('ごめん、それはまだ分からないや。学習キューに入れといたから、次は答えられるようにするね。' + hint,
        'unknown', conf, { learnQueued: true });
    }

    function feedback(entryId, good) {
      if (!entryId) return;
      var w = weights[entryId] || 1;
      w = good ? Math.min(2, w * 1.25) : Math.max(0.2, w * 0.6);
      weights[entryId] = Math.round(w * 1000) / 1000;
      saveJSON('hyperai_weights', weights);
    }

    function stats() {
      var cats = {};
      knowledge.forEach(function (e) { cats[e.category || 'その他'] = (cats[e.category || 'その他'] || 0) + 1; });
      return {
        knowledgeCount: knowledge.length,
        categories: cats,
        learnQueueCount: learnQueue.length,
        taughtCount: taught.length,
        turns: turn
      };
    }

    return {
      ask: ask,
      feedback: feedback,
      stats: stats,
      search: search,
      learnQueue: function () { return learnQueue.slice(); },
      summarize: summarize
    };
  }

  var api = { createBrain: createBrain, normalize: normalize, summarize: summarize, parseCalc: parseCalc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.HyperBrain = api;
})(typeof window !== 'undefined' ? window : globalThis);
