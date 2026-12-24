/**
 * HyperAI - brain core (Google Apps Script)
 *
 * Architecture: GAS = brain, Spreadsheet = memory, Docs/Drive = textbooks,
 * GitHub = code storage, HyperBrowsing = eyes/mouth (sends page text only
 * when the user taps).
 *
 * Honest limits: this is NOT a large language model. It answers from a
 * knowledge base via TF-IDF retrieval, does deterministic calculation /
 * date / unit / extractive summarization, says "I don't know" below a
 * confidence threshold, queues unknown questions for learning, and adjusts
 * knowledge weights from feedback.
 */

var CONFIG = {
  name: 'HyperAI',
  confidenceThreshold: 0.15,
  logConversation: false, // history-zero by default
  maxSummarySentences: 3,
  sheets: {
    knowledge: '知識',
    learningQueue: '学習キュー',
    feedback: 'フィードバック',
    userMemory: 'ユーザー記憶',
    conversation: '会話',
    settings: '設定'
  }
};

// Embedded fallback knowledge, used when no spreadsheet is available.
// Full seed lives in knowledge/seed.json and is imported into the sheet.
// Format: [category, keywords, question, answer]
var SEED_ROWS = [
  ['理科', '光合成 植物 酸素 二酸化炭素', '光合成とは何ですか', '光合成は、植物が光のエネルギーを使って二酸化炭素と水から養分（デンプンなど）を作り、酸素を放出する働きです。'],
  ['理科', '水 沸点 100度 沸騰', '水の沸点は何度ですか', '水の沸点は、1気圧（標準的な大気圧）で100℃です。気圧が低い山の上では100℃より低くなります。'],
  ['理科', '重力 地球 落ちる 引力', '重力とは何ですか', '重力は、地球が物体を中心方向へ引く力です。物体が地面に落ちるのは重力のためです。'],
  ['物理', '光 速さ 秒速 30万km', '光の速さはどれくらいですか', '光の速さは真空中で秒速約30万kmです。これより速いものは知られていません。'],
  ['物理', '音 速さ 秒速 340m', '音の速さはどれくらいですか', '音の速さは空気中で秒速約340m（気温15℃付近）です。気温が高いほど少し速くなります。'],
  ['化学', '水 化学式 H2O 水素 酸素', '水の化学式は何ですか', '水の化学式はH2Oで、水素原子2個と酸素原子1個からできています。'],
  ['化学', '二酸化炭素 CO2 化学式', '二酸化炭素の化学式は何ですか', '二酸化炭素の化学式はCO2で、炭素原子1個と酸素原子2個からできています。'],
  ['生物', '細胞 体 基本 単位', '細胞とは何ですか', '細胞は、生物の体をつくる基本単位です。人の体は数十兆個の細胞からできています。'],
  ['生物', 'DNA 遺伝子 設計図', 'DNAとは何ですか', 'DNAは、生物の体の設計図である遺伝情報を記録した物質で、細胞の核の中にあります。'],
  ['宇宙', '太陽系 惑星 8つ 順番', '太陽系の惑星はいくつありますか', '太陽系の惑星は水星・金星・地球・火星・木星・土星・天王星・海王星の8つです。'],
  ['宇宙', '月 地球 衛星 満ち欠け', '月はなぜ満ち欠けするのですか', '月は太陽の光を反射して光り、地球から見える光った部分の形が変わるため満ち欠けして見えます。周期は約29.5日です。'],
  ['地理', '日本 首都 東京', '日本の首都はどこですか', '日本の首都は東京です。'],
  ['地理', '日本 一番高い山 富士山 3776', '日本で一番高い山は何ですか', '日本で一番高い山は富士山で、高さは3776mです。'],
  ['地理', '日本 一番長い川 信濃川', '日本で一番長い川は何ですか', '日本で一番長い川は信濃川で、長さは約367kmです。'],
  ['地理', '世界 一番大きい国 ロシア 面積', '世界で一番面積が大きい国はどこですか', '世界で一番面積が大きい国はロシアです。'],
  ['地理', '世界 一番高い山 エベレスト', '世界で一番高い山は何ですか', '世界で一番高い山はヒマラヤ山脈のエベレストで、高さは約8849mです。'],
  ['歴史', '鎌倉幕府 源頼朝 1192', '鎌倉幕府を開いたのは誰ですか', '鎌倉幕府を開いたのは源頼朝です。征夷大将軍になったのは1192年とされます。'],
  ['歴史', '江戸幕府 徳川家康 1603', '江戸幕府を開いたのは誰ですか', '江戸幕府を開いたのは徳川家康で、1603年に征夷大将軍になりました。'],
  ['歴史', '明治維新 1868 江戸時代 終わり', '明治維新とは何ですか', '明治維新は、1868年ごろに江戸幕府が倒れ、明治政府が近代化を進めた変革です。'],
  ['数学', '円周率 パイ 3.14', '円周率とは何ですか', '円周率は円周÷直径の値で、約3.14159…と無限に続く数です。計算では3.14を使うことが多いです。'],
  ['数学', '三角形 内角 和 180度', '三角形の内角の和は何度ですか', '三角形の3つの内角の和は180度です。'],
  ['数学', '素数 2 3 5 7 割り切れる', '素数とは何ですか', '素数は、1と自分自身でしか割り切れない2以上の整数です。2、3、5、7、11などが素数です。'],
  ['国語', '俳句 五七五 季語', '俳句の決まりは何ですか', '俳句は五・七・五の17音で作り、季節を表す季語を入れるのが基本です。'],
  ['国語', '短歌 五七五七七 三十一音', '短歌の決まりは何ですか', '短歌は五・七・五・七・七の31音で作る日本の詩です。'],
  ['英語', 'thank you ありがとう 英語', 'ありがとうは英語で何と言いますか', '「ありがとう」は英語で "Thank you." と言います。'],
  ['英語', 'hello こんにちは 英語 あいさつ', 'こんにちはは英語で何と言いますか', '「こんにちは」は英語で "Hello." と言います。朝は "Good morning." です。'],
  ['野球', '野球 1チーム 何人 9人', '野球は1チーム何人ですか', '野球は1チーム9人で守り、打順も9人で回します。'],
  ['野球', '野球 ストライク 三振 3つ', '三振とは何ですか', '三振は、打者がストライクを3つ取られてアウトになることです。'],
  ['野球', '野球 ホームラン 塁 打者', 'ホームランとは何ですか', 'ホームランは、打者が本塁まで進塁できる打球で、フェンスを越えるものが代表的です。塁上の走者も全員生還します。'],
  ['野球', '野球 フォアボール 四球 4つ', 'フォアボールとは何ですか', 'フォアボール（四球）は、ボールが4つになると打者が一塁へ進めることです。'],
  ['テクノロジー', 'AI 人工知能 とは', 'AIとは何ですか', 'AI（人工知能）は、コンピュータが学習や推論など人間の知的作業の一部を行う技術の総称です。'],
  ['テクノロジー', 'インターネット とは 仕組み', 'インターネットとは何ですか', 'インターネットは、世界中のコンピュータ同士をつなぐネットワークのネットワークです。'],
  ['生活', '地震 身を守る 机 頭', '地震のときはどうすればいいですか', '地震のときは、まず頭を守り、机の下など安全な場所で揺れが収まるのを待ちます。揺れが収まったら火の元を確認し、必要なら避難します。'],
  ['生活', '熱中症 水分 塩分 暑い', '熱中症を防ぐにはどうすればいいですか', '熱中症予防には、こまめな水分と塩分の補給、涼しい場所での休憩、無理をしないことが大切です。'],
  ['社会', '日本 国会 立法 衆議院 参議院', '国会とは何ですか', '国会は日本の立法機関で、衆議院と参議院の二院からなり、法律を作ります。'],
  ['社会', '日本 憲法 三原則 国民主権 平和主義 基本的人権', '日本国憲法の三原則は何ですか', '日本国憲法の三原則は、国民主権、基本的人権の尊重、平和主義です。'],
  ['理科', '電気 回路 直列 並列', '直列回路と並列回路の違いは何ですか', '直列回路は部品を一本道につなぐ回路、並列回路は枝分かれしてつなぐ回路です。並列では1つ切れても他は流れ続けます。'],
  ['理科', '磁石 N極 S極 引き合う', '磁石の極同士はどうなりますか', '磁石は、異なる極（N極とS極）同士は引き合い、同じ極同士は反発します。'],
  ['宇宙', '地球 太陽 公転 1年 自転 1日', '地球の公転と自転とは何ですか', '地球は太陽の周りを約1年かけて回るのが公転、自分で回転するのが自転で約1日かかります。'],
  ['生物', '食物連鎖 生産者 消費者 分解者', '食物連鎖とは何ですか', '食物連鎖は、生物同士の「食べる・食べられる」のつながりです。植物などの生産者、動物などの消費者、菌類などの分解者がいます。'],
  ['化学', '酸 アルカリ pH リトマス', 'pHとは何ですか', 'pHは液体の酸性・アルカリ性の強さを表す値で、7が中性、7より小さいと酸性、大きいとアルカリ性です。'],
  ['物理', '圧力 力 面積 パスカル', '圧力とは何ですか', '圧力は、単位面積あたりにかかる力の大きさです。同じ力でも面積が小さいほど圧力は大きくなります。'],
  ['数学', '割合 パーセント 100分率', '割合とは何ですか', '割合は、比べる量÷もとにする量で表します。パーセントは割合を100倍した百分率です。'],
  ['地理', '日本 都道府県 47', '日本の都道府県はいくつありますか', '日本の都道府県は47です（1都・1道・2府・43県）。'],
  ['歴史', '太平洋戦争 終わり 1945 終戦', '太平洋戦争が終わったのは何年ですか', '太平洋戦争は1945年に終わりました。日本がポツダム宣言を受け入れたのは1945年8月です。'],
  ['テクノロジー', 'プログラミング コード 命令 コンピュータ', 'プログラミングとは何ですか', 'プログラミングは、コンピュータにさせたい処理を、決められた言語の命令として書くことです。'],
  ['生活', '睡眠 何時間 中学生 健康', '睡眠はどれくらい必要ですか', '中学生は一般に8〜10時間程度の睡眠が望ましいとされます。個人差がありますが、不足すると集中力が落ちます。'],
  ['野球', '野球 セカンド 二塁手 守備', 'セカンドの役割は何ですか', 'セカンド（二塁手）は二塁周辺を守り、ゴロ処理、盗塁への対応、ダブルプレーの中継などを担います。']
];

function seedKnowledge_() {
  return SEED_ROWS.map(function (r, i) {
    return {
      id: 'SEED' + (i + 1), category: r[0], keywords: r[1],
      question: r[2], answer: r[3], weight: 1.0, source: 'seed-embedded'
    };
  });
}

// ---- runtime state (per execution; durable state lives in the sheet) ----
var _knowledgeOverride = null;   // test hook / imported seed
var _userMemory = {};            // key -> value (session cache)
var _learningQueue = [];         // unknown questions (session cache)
var _lastKnowledgeId = null;
var _indexCache = null;

function setKnowledgeOverride(list) { _knowledgeOverride = list; _indexCache = null; }
function getLearningQueue() { return _learningQueue.slice(); }
function getUserMemory() { return Object.assign({}, _userMemory); }

// Extra embedded baseball knowledge (fallback; full set is in seed.json).
SEED_ROWS.push(
  ['野球', 'インフィールドフライ ルール 内野 フライ', 'インフィールドフライとは何ですか', 'インフィールドフライは、無死または一死で走者が一・二塁、または満塁のとき、内野手が普通に捕れるフェアフライで打者が自動的にアウトになるルールです。守備側がわざと落として併殺を狙うのを防ぐためです。'],
  ['野球', '振り逃げ 三振 捕手 落球 一塁', '振り逃げとは何ですか', '振り逃げは、三振の3つ目のストライクを捕手が正規に捕球できなかったとき、打者が一塁へ走れるルールです。一塁に走者がいるときは原則使えません（二死のときは除く）。'],
  ['野球', 'ボーク 投手 反則 走者 進塁', 'ボークとは何ですか', 'ボークは投手の反則投球・反則動作で、走者は1つ進塁します。投球動作の途中で止める、軸足を外さずに牽制のふりをするなどが当たります。'],
  ['野球', 'コリジョン ルール 本塁 捕手 衝突', 'コリジョンルールとは何ですか', 'コリジョンルールは、本塁での捕手と走者の危険な衝突を防ぐルールです。捕手はボールを持っていないのに走路をふさいではいけず、走者も捕手に体当たりしてはいけません。'],
  ['野球', 'リクエスト リプレー検証 判定 映像', 'リクエストとは何ですか', 'リクエストは、監督が審判の判定に映像検証を求める制度です。NPBでは原則1試合2回まで使え、判定が覆れば回数は減りません。'],
  ['野球', 'セカンド カバーリング 二塁 盗塁 カバー', 'セカンドのカバーリングとは何ですか', 'セカンドのカバーリングは、盗塁や牽制、バントなどで二塁に入って送球を受ける動きです。ショートと連携して、どちらが入るかを事前に決めておきます。'],
  ['野球', 'セカンド ダブルプレー 併殺 中継', 'セカンドのダブルプレーの動きはどうしますか', 'セカンドは二塁ベースに入って送球を受け、走者を避けながら素早く一塁へ転送します。ベースの踏み方と、走者とぶつからない体の逃がし方が大事です。'],
  ['野球', 'ストライクゾーン 判定 膝 肩 ホームベース', 'ストライクゾーンの定義は何ですか', 'ストライクゾーンは、ホームベース上の空間で、高さは打者の肩とズボンの上部の中間から膝頭の下部までと定義されます。ボールの一部でも通過すればストライクです。'],
  ['野球', 'スクイズ バント 三塁走者 作戦', 'スクイズとは何ですか', 'スクイズは、三塁走者が投球と同時に本塁へ走り、打者がバントして生還させる作戦です。セーフティスクイズは打球を見てから走ります。'],
  ['野球', 'エンドラン 作戦 走者 打者', 'エンドランとは何ですか', 'エンドランは、走者がスタートし、打者が必ず打つ（空振りしない）作戦です。併殺を避けたり、走者を進めたりするために使います。'],
  ['野球', 'スコアブック 守備番号 1 投手 2 捕手 4 セカンド', 'スコアブックの守備番号を教えて', '守備番号は1投手、2捕手、3一塁手、4二塁手（セカンド）、5三塁手、6遊撃手、7左翼手、8中堅手、9右翼手です。'],
  ['野球', 'フォークボール 球種 落ちる 変化球', 'フォークボールとはどんな球ですか', 'フォークボールは、ボールを指の間に挟んで投げ、本塁手前で急に落ちる変化球です。空振りを取るのに有効です。'],
  ['野球', 'グラブ 手入れ オイル 型付け 保管', 'グラブの手入れはどうすればいいですか', 'グラブは使った後に土を払い、汗を拭いて陰干しします。革が乾いてきたらグラブ用オイルを薄く塗り、ボールをはさんで型を保って保管します。'],
  ['野球', 'タッチアップ フライ 捕球 走者 進塁', 'タッチアップとは何ですか', 'タッチアップは、フライが捕球された後に走者が塁に戻って触れてから進塁することです。捕球前に離塁するとアウトになることがあります。'],
  ['野球', '故意落球 ルール 内野手 ライナー', '故意落球とは何ですか', '故意落球は、内野手が併殺を狙って捕れる打球をわざと落とす反則で、打者はアウトになりボールデッドとなります。']
);

// ---- text normalization & tokenization ----
function normalizeText_(text) {
  return String(text || '')
    .replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .replace(/　/g, ' ')
    .replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); })
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, function (c) {
      return { 'ぁ':'あ','ぃ':'い','ぅ':'う','ぇ':'え','ぉ':'お','っ':'つ','ゃ':'や','ゅ':'ゆ','ょ':'よ','ゎ':'わ' }[c];
    })
    .toLowerCase()
    .trim();
}

var STOP_BIGRAMS = { 'です': 1, 'ます': 1, 'して': 1, 'とは': 1, '何で': 1, 'くだ': 1, 'さい': 1, '教えて': 1, 'につ': 1, 'いて': 1 };

function tokenize_(text) {
  var t = normalizeText_(text);
  var tokens = [];
  var words = t.match(/[a-z0-9]+/g);
  if (words) tokens = tokens.concat(words);
  var jp = t.match(/[ぁ-んァ-ヶ一-龠ー]+/g);
  if (jp) {
    jp.forEach(function (seq) {
      if (seq.length === 1) { tokens.push(seq); return; }
      for (var i = 0; i < seq.length - 1; i++) {
        var bi = seq.substring(i, i + 2);
        if (!STOP_BIGRAMS[bi]) tokens.push(bi);
      }
      // whole keyword-length sequences help exact keyword hits
      if (seq.length >= 2 && seq.length <= 8) tokens.push('#' + seq);
    });
  }
  return tokens;
}

function buildIndex_(knowledge) {
  var docs = knowledge.map(function (k) {
    // keywords counted twice: they are the curated search terms
    var text = k.keywords + ' ' + k.keywords + ' ' + k.question + ' ' + k.category;
    var tf = {};
    tokenize_(text).forEach(function (tok) { tf[tok] = (tf[tok] || 0) + 1; });
    return { entry: k, tf: tf };
  });
  var df = {};
  docs.forEach(function (d) {
    Object.keys(d.tf).forEach(function (tok) { df[tok] = (df[tok] || 0) + 1; });
  });
  var n = docs.length || 1;
  docs.forEach(function (d) {
    d.vec = {}; d.norm = 0;
    Object.keys(d.tf).forEach(function (tok) {
      var idf = Math.log(1 + n / (df[tok] || 1));
      var w = (1 + Math.log(d.tf[tok])) * idf;
      d.vec[tok] = w; d.norm += w * w;
    });
    d.norm = Math.sqrt(d.norm) || 1;
  });
  return { docs: docs, df: df, n: n };
}

function getKnowledge_() {
  if (_knowledgeOverride) return _knowledgeOverride;
  var fromSheet = loadKnowledgeFromSheet_();
  if (fromSheet && fromSheet.length) return fromSheet;
  return seedKnowledge_();
}

function searchKnowledge(query, limit) {
  var knowledge = getKnowledge_();
  if (!_indexCache || _indexCache.size !== knowledge.length) {
    _indexCache = buildIndex_(knowledge);
    _indexCache.size = knowledge.length;
  }
  var idx = _indexCache;
  var qtf = {};
  tokenize_(query).forEach(function (tok) { qtf[tok] = (qtf[tok] || 0) + 1; });
  var qvec = {}, qnorm = 0;
  Object.keys(qtf).forEach(function (tok) {
    var idf = Math.log(1 + idx.n / (idx.df[tok] || 1));
    var w = (1 + Math.log(qtf[tok])) * idf;
    qvec[tok] = w; qnorm += w * w;
  });
  qnorm = Math.sqrt(qnorm) || 1;
  var scored = idx.docs.map(function (d) {
    var dot = 0;
    Object.keys(qvec).forEach(function (tok) {
      if (d.vec[tok]) dot += qvec[tok] * d.vec[tok];
    });
    var cosine = dot / (qnorm * d.norm);
    var weight = Math.max(0.1, Math.min(1.5, d.entry.weight || 1));
    var qTokens = Object.keys(qvec).filter(function (tok) { return tok.charAt(0) !== '#'; });
    var matched = qTokens.filter(function (tok) { return d.vec[tok]; }).length;
    var coverage = qTokens.length ? matched / qTokens.length : 0;
    // Exact-phrase bonus: curated keywords / question core appearing verbatim
    // in the query is a strong signal (helps at large knowledge scale).
    var bonus = 0;
    var qNorm = normalizeText_(query);
    String(d.entry.keywords || '').split(/\s+/).forEach(function (kw) {
      if (kw.length >= 2 && qNorm.indexOf(normalizeText_(kw)) >= 0) bonus += 0.04;
    });
    var qCore = normalizeText_(d.entry.question).replace(/(とは|って)?(何ですか|なに|何|ですか|ますか|教えて|\?|？)+$/g, '');
    if (qCore.length >= 3 && qNorm.indexOf(qCore) >= 0) bonus += 0.12;
    bonus = Math.min(0.25, bonus);
    // Richness bonus: among near-equal hits prefer the fuller answer.
    bonus += Math.min(0.03, String(d.entry.answer || '').length / 5000);
    return { entry: d.entry, score: cosine * weight + bonus, cosine: cosine, coverage: coverage, bonus: bonus };
  }).filter(function (s) { return s.score > 0; });
  scored.sort(function (a, b) { return b.score - a.score; });
  return scored.slice(0, limit || 3);
}

// ---- safe calculator (no eval) ----
function calculateExpression(expr, steps) {
  var s = normalizeText_(expr).replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/')
    .replace(/−/g, '-').replace(/\s+/g, '');
  var pos = 0;
  function peek() { return s.charAt(pos); }
  function parseExpr() {
    var v = parseTerm();
    while (peek() === '+' || peek() === '-') {
      var op = s.charAt(pos++); var lhs = v; var rhs = parseTerm();
      v = op === '+' ? v + rhs : v - rhs;
      if (steps) steps.push(formatNumber_(lhs) + op + formatNumber_(rhs) + '=' + formatNumber_(v));
    }
    return v;
  }
  function parseTerm() {
    var v = parseFactor();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      var op = s.charAt(pos++); var rhs = parseFactor();
      var lhs2 = v;
      if (op === '*') v *= rhs;
      else if (op === '/') { if (rhs === 0) throw new Error('0で割れないよ'); v /= rhs; }
      else v %= rhs;
      if (steps) steps.push(formatNumber_(lhs2) + op + formatNumber_(rhs) + '=' + formatNumber_(v));
    }
    return v;
  }
  function parseFactor() {
    var v = parseUnary();
    if (peek() === '^') { pos++; v = Math.pow(v, parseFactor()); }
    return v;
  }
  function parseUnary() {
    if (peek() === '-') { pos++; return -parseUnary(); }
    if (peek() === '+') { pos++; return parseUnary(); }
    return parseAtom();
  }
  function parseAtom() {
    if (peek() === '(') {
      pos++; var v = parseExpr();
      if (peek() !== ')') throw new Error('かっこが閉じてないよ');
      pos++; return v;
    }
    var m = /^[0-9]*\.?[0-9]+/.exec(s.substring(pos));
    if (m) { pos += m[0].length; return parseFloat(m[0]); }
    var fn = /^(sqrt|abs|pi)/.exec(s.substring(pos));
    if (fn) {
      pos += fn[0].length;
      if (fn[0] === 'pi') return Math.PI;
      if (peek() !== '(') throw new Error(fn[0] + 'の後ろにかっこがいるよ');
      pos++; var arg = parseExpr();
      if (peek() !== ')') throw new Error('かっこが閉じてないよ');
      pos++;
      return fn[0] === 'sqrt' ? Math.sqrt(arg) : Math.abs(arg);
    }
    throw new Error('式として読めなかったよ');
  }
  var result = parseExpr();
  if (pos !== s.length) throw new Error('式として読めなかったよ');
  return result;
}

function formatNumber_(v) {
  if (!isFinite(v)) return String(v);
  var r = Math.round(v * 1e10) / 1e10;
  return String(r);
}

// ---- unit conversion ----
var UNITS_ = {
  'km': ['length', 1000], 'm': ['length', 1], 'cm': ['length', 0.01], 'mm': ['length', 0.001],
  'kg': ['mass', 1000], 'g': ['mass', 1], 'mg': ['mass', 0.001], 't': ['mass', 1000000],
  'l': ['volume', 1000], 'ml': ['volume', 1], 'cc': ['volume', 1],
  '時間': ['time', 3600], '分': ['time', 60], '秒': ['time', 1], '日': ['time', 86400]
};

function convertUnit(text) {
  var t = normalizeText_(text).replace(/\s+/g, '');
  var temp = /(-?[0-9]*\.?[0-9]+)(℃|度c|°c|度)(は|を)?(華氏|°f|f)/.exec(t);
  if (temp) {
    var c = parseFloat(temp[1]);
    return c + '℃は華氏' + formatNumber_(c * 9 / 5 + 32) + '°Fだよ。';
  }
  var temp2 = /(-?[0-9]*\.?[0-9]+)(°f|華氏)(は|を)?(℃|度|摂氏)/.exec(t);
  if (temp2) {
    var f = parseFloat(temp2[1]);
    return '華氏' + f + '°Fは' + formatNumber_((f - 32) * 5 / 9) + '℃だよ。';
  }
  var m = /(-?[0-9]*\.?[0-9]+)(km|cm|mm|m|kg|mg|g|t|ml|cc|l|時間|分|秒|日)(は|を)?何?(km|cm|mm|m|kg|mg|g|t|ml|cc|l|時間|分|秒|日)/.exec(t);
  if (!m) return null;
  var from = UNITS_[m[2]], to = UNITS_[m[4]];
  if (!from || !to || from[0] !== to[0]) return null;
  var value = parseFloat(m[1]) * from[1] / to[1];
  return m[1] + m[2] + 'は' + formatNumber_(value) + m[4] + 'だよ。';
}

// ---- date ----
function dateAnswer(text, now) {
  var t = normalizeText_(text);
  var d = now ? new Date(now) : new Date();
  var days = ['日', '月', '火', '水', '木', '金', '土'];
  function fmt(date) {
    return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() +
      '日（' + days[date.getDay()] + '曜日）';
  }
  var until = /(?:([0-9]{4})年)?([0-9]{1,2})月([0-9]{1,2})日まであと何日/.exec(t);
  if (until) {
    var year = until[1] ? parseInt(until[1], 10) : d.getFullYear();
    var target = new Date(year, parseInt(until[2], 10) - 1, parseInt(until[3], 10));
    var today = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (!until[1] && target < today) target = new Date(year + 1, target.getMonth(), target.getDate());
    var diff = Math.round((target - today) / 86400000);
    return fmt(target) + 'まであと' + diff + '日だよ。';
  }
  if (/明日/.test(t)) { var tm = new Date(d); tm.setDate(tm.getDate() + 1); return '明日は' + fmt(tm) + 'だよ。'; }
  if (/昨日/.test(t)) { var yd = new Date(d); yd.setDate(yd.getDate() - 1); return '昨日は' + fmt(yd) + 'だよ。'; }
  if (/今日|何日|何曜日/.test(t)) return '今日は' + fmt(d) + 'だよ。';
  return null;
}

// ---- extractive summarization ----
function summarizeText(text, maxSentences) {
  var clean = String(text || '').replace(/\s+/g, ' ').trim();
  var sentences = clean.match(/[^。！？.!?]+[。！？.!?]?/g) || [];
  sentences = sentences.map(function (s) { return s.trim(); }).filter(function (s) { return s.length >= 4; });
  if (sentences.length <= (maxSentences || CONFIG.maxSummarySentences)) return sentences.join('');
  var freq = {};
  tokenize_(clean).forEach(function (tok) { freq[tok] = (freq[tok] || 0) + 1; });
  var scored = sentences.map(function (s, i) {
    var score = 0, seen = {};
    tokenize_(s).forEach(function (tok) {
      if (!seen[tok]) { score += freq[tok] || 0; seen[tok] = 1; }
    });
    score = score / Math.sqrt(s.length);
    if (i === 0) score *= 1.3; // lead sentence bonus
    return { s: s, i: i, score: score };
  });
  var top = scored.slice().sort(function (a, b) { return b.score - a.score; })
    .slice(0, maxSentences || CONFIG.maxSummarySentences)
    .sort(function (a, b) { return a.i - b.i; });
  return top.map(function (x) { return x.s; }).join('');
}

// ---- tools (Gemini-like text tasks, dictionary/template based) ----
var DICT_JA_EN = {
  'ありがとう': 'Thank you', 'こんにちは': 'Hello', 'おはよう': 'Good morning',
  'こんばんは': 'Good evening', 'さようなら': 'Goodbye', 'すみません': 'Excuse me / I am sorry',
  'お願いします': 'Please', 'はい': 'Yes', 'いいえ': 'No', '水': 'water', '食べ物': 'food',
  '学校': 'school', '先生': 'teacher', '友達': 'friend', '家族': 'family', '家': 'house / home',
  '本': 'book', '車': 'car', '電車': 'train', '天気': 'weather', '雨': 'rain', '雪': 'snow',
  '海': 'sea', '山': 'mountain', '川': 'river', '空': 'sky', '太陽': 'sun', '月': 'moon',
  '星': 'star', '地球': 'Earth', '野球': 'baseball', 'サッカー': 'soccer', '音楽': 'music',
  '映画': 'movie', '写真': 'photo / picture', '電話': 'phone', 'パソコン': 'computer',
  'スマホ': 'smartphone', '仕事': 'work / job', '勉強': 'study', '宿題': 'homework',
  '試験': 'exam / test', '質問': 'question', '答え': 'answer', '言葉': 'word / language',
  '日本': 'Japan', '日本語': 'Japanese', '英語': 'English', '今日': 'today', '明日': 'tomorrow',
  '昨日': 'yesterday', '朝': 'morning', '夜': 'night', '時間': 'time', 'お金': 'money',
  '店': 'shop / store', '駅': 'station', '病院': 'hospital', '公園': 'park', '図書館': 'library',
  '犬': 'dog', '猫': 'cat', '鳥': 'bird', '魚': 'fish', '花': 'flower', '木': 'tree',
  '大きい': 'big / large', '小さい': 'small', '新しい': 'new', '古い': 'old', '速い': 'fast',
  '遅い': 'slow', '強い': 'strong', '弱い': 'weak', '嬉しい': 'happy', '悲しい': 'sad',
  '楽しい': 'fun', '難しい': 'difficult', '簡単': 'easy / simple', '大切': 'important',
  '安全': 'safe / safety', '危険': 'dangerous', '無料': 'free (no charge)', '自由': 'free / freedom',
  '平和': 'peace', '夢': 'dream', '希望': 'hope', '未来': 'future', '過去': 'past',
  '練習': 'practice', '試合': 'game / match', '勝利': 'victory / win', 'チーム': 'team',
  '投手': 'pitcher', '打者': 'batter', '捕手': 'catcher', '審判': 'umpire',
  '頑張って': 'Good luck / Do your best', 'おめでとう': 'Congratulations',
  '誕生日': 'birthday', 'お誕生日おめでとう': 'Happy birthday',
  'はじめまして': 'Nice to meet you', 'よろしく': 'Nice to meet you / Thank you in advance',
  'いただきます': 'Let us eat (said before a meal)', 'ごちそうさま': 'Thank you for the meal',
  'おやすみ': 'Good night', '行ってきます': 'I am off (leaving home)',
  'ただいま': 'I am home', 'おかえり': 'Welcome home'
};

function translateText(text) {
  var t = String(text || '').trim();
  var m = /^(.+?)(を|は|って)?(英語|日本語)で(何|なん)(て|と)?(言いますか|いう|言う)?[？?]?$/.exec(t) ||
          /^(.+?)(を|は)?(英語|日本語)に(翻訳|訳)して[。！!]?$/.exec(t);
  if (!m) return null;
  var word = m[1].trim().replace(/[「『"']/g, '').replace(/[」』"']$/, '');
  var target = m[3];
  if (target === '英語') {
    if (DICT_JA_EN[word]) return '「' + word + '」は英語で "' + DICT_JA_EN[word] + '" だよ。';
    return 'ごめん、「' + word + '」はまだ辞書にないんだ。学習キューに入れとくね。';
  }
  var lower = word.toLowerCase();
  for (var ja in DICT_JA_EN) {
    if (DICT_JA_EN[ja].toLowerCase().split(' / ')[0] === lower) {
      return '"' + word + '" は日本語で「' + ja + '」だよ。';
    }
  }
  return 'ごめん、"' + word + '" はまだ辞書にないんだ。学習キューに入れとくね。';
}

function extractTopic_(text, patterns) {
  for (var i = 0; i < patterns.length; i++) {
    var m = patterns[i].exec(text);
    if (m && m[1]) return m[1].trim();
  }
  return 'テーマ';
}

function writingTemplate(text) {
  var topic = extractTopic_(text, [
    /(.+?)について(作文|手紙|企画書|自己紹介|文章)/,
    /(.+?)の(作文|手紙|企画書|自己紹介|お礼文)/,
    /(作文|手紙|企画書|自己紹介|お礼文).{0,4}(書いて|作って)/
  ]);
  if (/企画書/.test(text)) {
    return '企画書の下書きを作ったよ。［　］を埋めてね。\n\n' +
      '【企画名】' + topic + '\n【目的】なぜやるのかを1文で\n【内容】何をするのか、具体的に3つ\n' +
      '【対象】誰のためか\n【スケジュール】いつまでに何をするか\n【必要なもの】人・物・お金\n' +
      '【期待できる効果】うまくいくと何が良くなるか\n【リスクと対策】困りそうなことと、その備え';
  }
  if (/手紙|お礼/.test(text)) {
    return '手紙の下書きだよ。［　］を埋めてね。\n\n' +
      '［相手の名前］さんへ\n\nこんにちは。［自分の名前］です。\n' +
      topic + 'のことで、手紙を書きました。\n' +
      '［一番伝えたいことを2〜3文で］\n［相手への感謝や気持ちを1文で］\n\n' +
      'また会える日を楽しみにしています。\n［日付］　［自分の名前］';
  }
  if (/自己紹介/.test(text)) {
    return '自己紹介の下書きだよ。\n\n' +
      'はじめまして、［名前］です。［学年・所属］です。\n' +
      '好きなことは' + topic + 'で、［具体的なエピソードを1つ］。\n' +
      '得意なことは［　］、これから頑張りたいことは［　］です。\nよろしくお願いします。';
  }
  return '作文の下書きの型を作ったよ。［　］を埋めていくと完成するよ。\n\n' +
    '【はじめ】' + topic + 'について、私は［自分の考え・体験］と思います。\n' +
    '【なか1】まず、［理由や出来事1］。たとえば［具体例］。\n' +
    '【なか2】次に、［理由や出来事2］。そのとき［気持ち］でした。\n' +
    '【おわり】このことから、［まとめ・これからどうしたいか］と考えました。';
}

function ideaList(text) {
  var topic = extractTopic_(text, [/(.+?)の(アイデア|案)/, /(.+?)について(アイデア|案)/]);
  var angles = [
    '逆にしてみる', '大きく／小さくしてみる', '組み合わせてみる', '速くしてみる',
    '無料にしてみる', 'ゲームにしてみる', '友達と一緒にやる形にする', '記録して見える化する'
  ];
  var lines = angles.map(function (a, i) {
    return (i + 1) + '. ' + topic + 'を「' + a + '」とどうなる？';
  });
  return topic + 'のアイデア出しだよ。気になる番号を深掘りしよう。\n' + lines.join('\n');
}

function planTemplate(text) {
  var topic = extractTopic_(text, [/(.+?)の(計画|スケジュール|段取り)/, /(.+?)を(計画|段取り)/]);
  return topic + 'の計画の型だよ。\n' +
    '1. ゴール：終わったとき何ができていれば成功？\n' +
    '2. やること一覧：必要な作業を全部書き出す\n' +
    '3. 順番：先にやらないと進まないものから並べる\n' +
    '4. 期限：それぞれ「いつまで」を決める\n' +
    '5. 準備物：人・物・お金・場所\n' +
    '6. チェック：途中で進み具合を確認する日を決める\n' +
    '7. 予備日：遅れたときのための余裕を1日入れる';
}

var _lastQuiz = null;

function makeQuiz(text) {
  var knowledge = getKnowledge_();
  var categories = [];
  knowledge.forEach(function (k) { if (categories.indexOf(k.category) < 0) categories.push(k.category); });
  var category = null;
  categories.forEach(function (c) { if (text.indexOf(c) >= 0) category = c; });
  var pool = category ? knowledge.filter(function (k) { return k.category === category; }) : knowledge;
  if (pool.length < 4) pool = knowledge;
  if (pool.length < 4) return null;
  var seed = 0;
  for (var i = 0; i < text.length; i++) seed = (seed * 31 + text.charCodeAt(i)) >>> 0;
  seed = (seed + Math.floor(Math.random() * 100000)) >>> 0;
  function rnd() { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; }
  var correct = pool[Math.floor(rnd() * pool.length)];
  var choices = [correct];
  var guard = 0;
  while (choices.length < 4 && guard++ < 100) {
    var cand = pool[Math.floor(rnd() * pool.length)];
    if (choices.indexOf(cand) < 0) choices.push(cand);
  }
  // shuffle
  for (var j = choices.length - 1; j > 0; j--) {
    var r = Math.floor(rnd() * (j + 1));
    var tmp = choices[j]; choices[j] = choices[r]; choices[r] = tmp;
  }
  var labels = ['A', 'B', 'C', 'D'];
  var answerIndex = choices.indexOf(correct);
  _lastQuiz = { answerLabel: labels[answerIndex], answer: correct.answer, question: correct.question };
  var lines = choices.map(function (c, i) {
    var short = c.answer.length > 60 ? c.answer.substring(0, 60) + '…' : c.answer;
    return labels[i] + '. ' + short;
  });
  return {
    text: 'クイズだよ！（' + correct.category + '）\n' + correct.question + '\n' +
      lines.join('\n') + '\n\n答えはA〜Dのどれ？「答えは？」って聞いたら教えるよ。',
    quiz: { question: correct.question, category: correct.category, answer_label: labels[answerIndex] }
  };
}

function explainAnswer(text) {
  var simple = /小学生|簡単|やさしく|易しく/.test(text);
  var detailed = /詳しく|くわしく/.test(text);
  var query = text.replace(/(小学生向けに|簡単に|やさしく|易しく|詳しく|くわしく)/g, '')
    .replace(/(説明して|教えて|解説して)[。！!？?]?$/, '').trim();
  var hits = searchKnowledge(query, 3);
  if (!hits.length || hits[0].score < CONFIG.confidenceThreshold) return null;
  var top = hits[0].entry;
  _lastKnowledgeId = top.id;
  if (simple) {
    var first = top.answer.split('。')[0] + '。';
    return '簡単に言うとね、' + first + ' もっと知りたくなったら「詳しく」って言ってね。';
  }
  if (detailed) {
    var related = hits.slice(1).map(function (h) { return '・' + h.entry.answer; }).join('\n');
    return top.answer + (related ? '\n\n関連することも置いとくね。\n' + related : '');
  }
  return top.answer;
}

// ---- brain strengthening: synonyms, context, self-check ----
var SYNONYMS_ = {
  'セカンド': '二塁手', 'ショート': '遊撃手', 'ピッチャー': '投手', 'キャッチャー': '捕手',
  'ファースト': '一塁手', 'サード': '三塁手', 'ホームラン': '本塁打', '本塁打': 'ホームラン',
  'フォアボール': '四球', '四球': 'フォアボール', 'デッドボール': '死球',
  'バッター': '打者', 'ランナー': '走者', 'グラウンド': '球場', 'グローブ': 'グラブ',
  '速さ': '速度', 'スピード': '速度 球速', '大きさ': '面積 大きい', '高さ': '標高',
  '一番': '最も 最大', 'いちばん': '最も 最大', 'なぜ': '理由 ため', 'なんで': '理由 ため',
  'どうして': '理由 ため', '仕組み': 'しくみ 原理', 'しくみ': '仕組み 原理',
  'スマホ': 'スマートフォン', 'パソコン': 'コンピュータ', 'AI': '人工知能',
  '人工知能': 'AI', 'お金': '貨幣 経済', '貯金': '預金 貯蓄', '勉強': '学習',
  'テスト': '試験', '宿題': '課題', '先生': '教師', '医者': '医師',
  '病気': '疾患 健康', '運動': 'スポーツ', '歌': '音楽 曲', '絵': '美術',
  '昔': '歴史 過去', '戦争': '戦い 歴史', '国': '国家', '町': '都市',
  '海': '海洋', '山': '山脈 峰', '川': '河川', '雨': '降水 天気',
  '電気': '電力 回路', '力': 'エネルギー', '熱': '温度', '光': '光線',
  '音': '音波', '細胞': '生物 体', '遺伝': 'DNA 遺伝子'
};

function expandSynonyms_(text) {
  var extra = [];
  Object.keys(SYNONYMS_).forEach(function (key) {
    if (text.indexOf(key) >= 0) extra.push(SYNONYMS_[key]);
  });
  return extra.length ? text + ' ' + extra.join(' ') : text;
}

var _context = {
  lastTopic: null, lastCategory: null, lastQuestion: null,
  lastAnswer: null, lastKnowledgeId: null, turns: 0
};
function getContext() { return Object.assign({}, _context); }

function rememberContext_(question, answer, entry) {
  _context.lastQuestion = question;
  _context.lastAnswer = answer;
  _context.turns++;
  if (entry) {
    _context.lastTopic = entry.question;
    _context.lastCategory = entry.category;
    _context.lastKnowledgeId = entry.id;
    _lastKnowledgeId = entry.id;
  }
}

function confidenceLabel_(score) {
  if (score >= 0.45) return { level: 'high', text: '自信あるよ' };
  if (score >= 0.28) return { level: 'mid', text: 'たぶんこれだと思う' };
  return { level: 'low', text: '自信は低め' };
}

function queueLearning_(question, note) {
  _learningQueue.push({ question: question, note: note || '', at: new Date().toISOString() });
  appendSheetRow_(CONFIG.sheets.learningQueue,
    [new Date(), question, '未学習', '', note || '']);
}

function applyFeedback_(verdict, knowledgeId) {
  var id = knowledgeId || _lastKnowledgeId;
  if (!id) return 'どの答えへの評価か分からなかったよ。質問の直後に言ってね。';
  var knowledge = getKnowledge_();
  var entry = null;
  knowledge.forEach(function (k) { if (k.id === id) entry = k; });
  if (!entry) return 'その知識が見つからなかったよ。';
  var delta = verdict === 'good' ? 0.1 : -0.2;
  entry.weight = Math.max(0.1, Math.min(2.0, (entry.weight || 1) + delta));
  _indexCache = null;
  updateSheetWeight_(id, entry.weight);
  appendSheetRow_(CONFIG.sheets.feedback, [new Date(), _context.lastQuestion || '', id, verdict, '']);
  if (verdict === 'bad') queueLearning_(_context.lastQuestion || entry.question, 'badフィードバック');
  return verdict === 'good'
    ? 'やった、ありがとう！その知識を強くしといたよ。'
    : '教えてくれてありがとう。弱くして、学習キューにも入れといた。次はもっと良くするね。';
}

function comparisonAnswer_(text) {
  var m = /^(.+?)と(.+?)(の違い|を比較|の比較|どっち)/.exec(text);
  if (!m) return null;
  var a = searchKnowledge(m[1], 1)[0];
  var b = searchKnowledge(m[2], 1)[0];
  if (!a || !b || a.score < CONFIG.confidenceThreshold || b.score < CONFIG.confidenceThreshold) return null;
  return '比べてみるね。\n【' + m[1] + '】' + a.entry.answer +
    '\n【' + m[2] + '】' + b.entry.answer +
    '\n共通点や違いをもっと知りたかったら、どっちを深掘りするか教えて。';
}

function followUpAnswer_(text) {
  if (!_context.lastTopic) return null;
  if (/^(それは|それって|もっと詳しく|詳しく|なんで|なぜ|どうして|例えば|たとえば)/.test(text)) {
    var hits = searchKnowledge(_context.lastTopic + ' ' + text, 3);
    var others = hits.filter(function (h) { return h.entry.id !== _context.lastKnowledgeId; });
    if (/なんで|なぜ|どうして/.test(text)) {
      var base = _context.lastAnswer || '';
      return '理由の手がかりはこれだよ。' + base +
        (others.length ? '\n関連では、' + others[0].entry.answer : '');
    }
    if (others.length && others[0].score >= CONFIG.confidenceThreshold) {
      rememberContext_(text, others[0].entry.answer, others[0].entry);
      return 'さっきの話の続きだね。' + others[0].entry.answer;
    }
    return 'さっきの答えをもう一回置いとくね。' + (_context.lastAnswer || '');
  }
  return null;
}

// ---- main entry ----
function handleMessage(input) {
  var req = typeof input === 'string' ? { message: input } : (input || {});
  var text = String(req.message || req.text || '').trim();
  var now = req.now || null;

  if (req.action === 'ping') {
    return { ok: true, name: CONFIG.name, knowledge: getKnowledge_().length };
  }
  if (req.action === 'feedback') {
    return { ok: true, intent: 'feedback', answer: applyFeedback_(req.verdict, req.knowledge_id) };
  }
  if (req.action === 'summarize') {
    return { ok: true, intent: 'summarize', answer: summarizeText(req.text || text) };
  }
  if (req.action === 'remember') {
    _userMemory[req.key] = req.value;
    appendSheetRow_(CONFIG.sheets.userMemory, [new Date(), req.key, req.value, '']);
    return { ok: true, intent: 'remember', answer: '覚えたよ！「' + req.key + '」は「' + req.value + '」だね。' };
  }
  if (!text) return { ok: false, intent: 'empty', answer: '何か聞いてみて。野球でも勉強でも、なんでもいいよ。' };

  var emergency = emergencyAnswer(text);
  if (emergency) return { ok: true, intent: 'emergency', answer: emergency };

  var t = normalizeText_(text);

  // quiz answer reveal
  if (/答えは/.test(text) && _lastQuiz) {
    var qa = '答えは' + _lastQuiz.answerLabel + 'だよ。' + _lastQuiz.answer;
    _lastQuiz = null;
    return { ok: true, intent: 'quiz_answer', answer: qa };
  }
  // feedback by chat
  if (/^(合ってる|あってる|正解|いいね|その通り)/.test(text)) {
    return { ok: true, intent: 'feedback', answer: applyFeedback_('good') };
  }
  if (/^(違う|ちがう|間違ってる|まちがってる|不正解)/.test(text)) {
    return { ok: true, intent: 'feedback', answer: applyFeedback_('bad') };
  }
  // remember / recall
  var rem = /^覚えて[:：]?\s*(.+?)は(.+?)(だよ|です|だ)?[。！!]?$/.exec(text);
  if (rem) {
    _userMemory[rem[1].trim()] = rem[2].trim();
    appendSheetRow_(CONFIG.sheets.userMemory, [new Date(), rem[1].trim(), rem[2].trim(), '']);
    return { ok: true, intent: 'remember', answer: '覚えたよ！「' + rem[1].trim() + '」は「' + rem[2].trim() + '」だね。' };
  }
  var memoryKeys = Object.keys(_userMemory);
  for (var i = 0; i < memoryKeys.length; i++) {
    if (text.indexOf(memoryKeys[i]) >= 0 && /(何|なに|教えて|は[？?])/.test(text)) {
      return { ok: true, intent: 'recall', answer: memoryKeys[i] + 'は「' + _userMemory[memoryKeys[i]] + '」だよ。覚えてるよ。' };
    }
  }
  // greeting / thanks / identity / capability
  if (/^(こんにちは|こんばんは|おはよう|やあ|やっほ|ただいま|おつかれ|hello|hi)/i.test(text)) {
    return { ok: true, intent: 'greeting', answer: 'やっほー！HyperAIだよ。野球でも勉強でも、気軽に聞いてね。' };
  }
  if (/ありがとう/.test(text) && !/(英語|日本語)で/.test(text)) {
    return { ok: true, intent: 'thanks', answer: 'どういたしまして！またいつでも聞いてね。' };
  }
  if (/名前は|誰ですか|だれ/.test(text) && /あなた|君|きみ/.test(text)) {
    return { ok: true, intent: 'identity', answer: 'ぼくはHyperAI。GASとスプレッドシートでイチから作られた、友達みたいなAIだよ。' };
  }
  if (/何ができる|できること/.test(text)) {
    return { ok: true, intent: 'capability', answer: '質問に答える（特に野球は厚め）、計算、単位変換、日付、要約、翻訳（辞書の範囲）、作文や企画書の下書き、アイデア出し、計画、クイズ、レベル別の説明ができるよ。画像生成や音声はまだできないんだ。' };
  }
  var dialogue = dialogueAnswer(text);
  if (dialogue) return { ok: true, intent: 'dialogue', answer: dialogue };
  // follow-up using context
  var follow = followUpAnswer_(text);
  if (follow) return { ok: true, intent: 'followup', answer: follow };
  // comparison
  var comp = comparisonAnswer_(text);
  if (comp) return { ok: true, intent: 'compare', answer: comp };
  // tools
  if (/(^クイズ|クイズを|クイズちょうだい|クイズ作って|クイズ出して)/.test(text.replace(/スクイズ/g, ''))) {
    var quiz = makeQuiz(text);
    if (quiz) return { ok: true, intent: 'quiz', answer: quiz.text, quiz: quiz.quiz };
  }
  var translated = translateText(text);
  if (translated) {
    if (/まだ辞書にない/.test(translated)) queueLearning_(text, '翻訳辞書にない');
    return { ok: true, intent: 'translate', answer: translated };
  }
  if (/(作文|手紙|企画書|自己紹介|お礼文).*(書いて|作って|下書き|手伝って)/.test(text)) {
    return { ok: true, intent: 'writing', answer: writingTemplate(text) };
  }
  if (/アイデア|案を出して|案ちょうだい/.test(text)) {
    return { ok: true, intent: 'idea', answer: ideaList(text) };
  }
  if (/計画|スケジュール|段取り/.test(text) && /(立てて|作って|考えて|どうする)/.test(text)) {
    return { ok: true, intent: 'plan', answer: planTemplate(text) };
  }
  if (/小学生|簡単に|やさしく|詳しく|くわしく/.test(text) && /説明|教えて|解説/.test(text)) {
    var explained = explainAnswer(text);
    if (explained) return { ok: true, intent: 'explain', answer: explained };
  }
  var logic = logicAnswer(text);
  if (logic) return { ok: true, intent: 'logic', answer: logic };
  var grammar = grammarAnswer(text);
  if (grammar) return { ok: true, intent: 'grammar', answer: grammar };
  var metaphor = metaphorAnswer(text);
  if (metaphor) return { ok: true, intent: 'metaphor', answer: metaphor };
  // summarize: "要約して：<long text>" or long text + 要約
  var sumMatch = /要約(して)?[:：\n]([\s\S]+)/.exec(text);
  if (sumMatch && sumMatch[2].trim().length >= 30) {
    return { ok: true, intent: 'summarize', answer: summarizeText(sumMatch[2]) };
  }
  if (/要約/.test(text) && text.length >= 120) {
    return { ok: true, intent: 'summarize', answer: summarizeText(text.replace(/要約して[。！!]?$/, '')) };
  }
  // unit conversion before calc (contains numbers + units)
  var unit = convertUnit(text);
  if (unit) return { ok: true, intent: 'unit', answer: unit };
  // date
  var date = dateAnswer(text, now);
  if (date && /今日|明日|昨日|何日|何曜日|あと何日/.test(text)) {
    return { ok: true, intent: 'date', answer: date };
  }
  // calculation
  var expr = text.replace(/計算して|計算|答えは|を|は[？?]?$|=[？?]?$/g, '').trim();
  if (/[0-9]/.test(expr) && /[\+\-\*\/\%\^×÷]/.test(expr) &&
      /^[0-9\s\+\-\*\/\%\^\(\)\.×÷,sqrtabspi]+$/i.test(expr)) {
    try {
      var steps = [];
      var value = calculateExpression(expr, steps);
      var answer = expr + ' = ' + formatNumber_(value) + ' だよ。';
      if (steps.length > 1) answer += '\n途中式：' + steps.join(' → ');
      return { ok: true, intent: 'calculate', answer: answer, value: value, steps: steps };
    } catch (e) {
      return { ok: true, intent: 'calculate', answer: 'ごめん、' + e.message + '。式をもう一回書いてみて。' };
    }
  }
  // knowledge question
  var hits = searchKnowledge(expandSynonyms_(text), 3);
  var top = hits[0];
  // Self-check: a long katakana proper noun absent from the top hit means
  // the question is probably about something we do not know.
  var properNouns = text.match(/[ァ-ヶー]{4,}/g) || [];
  var unknownProper = false;
  if (top) {
    var topText = normalizeText_(top.entry.keywords + ' ' + top.entry.question);
    properNouns.forEach(function (pn) {
      if (topText.indexOf(normalizeText_(pn)) < 0) unknownProper = true;
    });
  }
  if (top && top.score >= CONFIG.confidenceThreshold && top.coverage >= 0.2 && !unknownProper) {
    var conf = confidenceLabel_(top.score);
    var answerText = top.entry.answer;
    // combine a second knowledge piece when it is nearly as relevant
    var combined = false;
    if (hits[1] && hits[1].score >= CONFIG.confidenceThreshold &&
        ((hits[1].score / top.score > 0.8 && /と|両方|詳しく/.test(text)) ||
         (top.entry.answer.length < 70 && hits[1].score / top.score > 0.6))) {
      answerText += '\nあわせて言うと、' + hits[1].entry.answer;
      combined = true;
    }
    if (conf.level === 'low') {
      answerText = '自信は低めだけど、たぶんこれだと思う。' + answerText +
        '\n違ったら「違う」って教えてね。覚え直すよ。';
    } else if (hits[1] && hits[1].score / top.score > 0.9 && !combined) {
      answerText += '\n（似た話題だと「' + hits[1].entry.question + '」もあるよ）';
    }
    rememberContext_(text, top.entry.answer, top.entry);
    logConversation_(text, answerText, 'question', top.score);
    return {
      ok: true, intent: 'question', answer: answerText,
      confidence: Math.round(Math.min(0.99, top.score) * 100) / 100,
      confidence_level: conf.level, category: top.entry.category,
      knowledge_id: top.entry.id
    };
  }
  // unknown: honest + learning queue
  queueLearning_(text, '信頼度不足');
  rememberContext_(text, null, null);
  return {
    ok: true, intent: 'unknown', confidence: top ? Math.round(top.score * 100) / 100 : 0,
    answer: 'ごめん、それはまだ知らないんだ。知ったかぶりはしないよ。' +
      '学習キューに入れといたから、答えを教えてくれたら次から答えられるようになるよ！'
  };
}

// ---- spreadsheet memory (all guarded; absent sheet = fallback mode) ----
function getSheet_(name) {
  try {
    if (typeof SpreadsheetApp === 'undefined') return null;
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return null;
    return ss.getSheetByName(name);
  } catch (e) { return null; }
}

function loadKnowledgeFromSheet_() {
  var sheet = getSheet_(CONFIG.sheets.knowledge);
  if (!sheet) return null;
  try {
    var values = sheet.getDataRange().getValues();
    var list = [];
    for (var i = 1; i < values.length; i++) {
      var r = values[i];
      if (!r[4]) continue; // answer required
      list.push({
        id: String(r[0] || ('K' + i)), category: String(r[1] || ''),
        keywords: String(r[2] || ''), question: String(r[3] || ''),
        answer: String(r[4]), weight: parseFloat(r[5]) || 1,
        source: String(r[6] || 'sheet')
      });
    }
    return list.length ? list : null;
  } catch (e) { return null; }
}

function appendSheetRow_(sheetName, row) {
  var sheet = getSheet_(sheetName);
  if (!sheet) return false;
  try { sheet.appendRow(row); return true; } catch (e) { return false; }
}

function updateSheetWeight_(id, weight) {
  var sheet = getSheet_(CONFIG.sheets.knowledge);
  if (!sheet) return false;
  try {
    var values = sheet.getDataRange().getValues();
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]) === String(id)) {
        sheet.getRange(i + 1, 6).setValue(weight);
        sheet.getRange(i + 1, 8).setValue(new Date());
        return true;
      }
    }
  } catch (e) { /* fall through */ }
  return false;
}

function logConversation_(question, answer, intent, confidence) {
  if (!CONFIG.logConversation) return; // history-zero by default
  appendSheetRow_(CONFIG.sheets.conversation,
    [new Date(), 'user', question, intent, confidence]);
  appendSheetRow_(CONFIG.sheets.conversation,
    [new Date(), 'hyperai', answer, intent, confidence]);
}

// ---- GAS Web app API ----
function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(req) {
  try {
    if (typeof PropertiesService === 'undefined') return true;
    var token = PropertiesService.getScriptProperties().getProperty('HYPERAI_TOKEN');
    if (!token) return true;
    return req && req.token === token;
  } catch (e) { return true; }
}

function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action === 'ping') return jsonOut_(handleMessage({ action: 'ping' }));
  return HtmlService.createHtmlOutput(CHAT_HTML_)
    .setTitle('HyperAI')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  var req = {};
  try { req = JSON.parse(e.postData.contents); } catch (err) { req = {}; }
  if (!checkToken_(req)) return jsonOut_({ ok: false, error: 'unauthorized' });
  if (req.action === 'gemini') return jsonOut_(geminiProxy_(req));
  return jsonOut_(handleMessage(req));
}

// Gemini proxy: API key lives only in Script Properties (GEMINI_API_KEY),
// never in the APK, browser page, or GitHub.
function geminiProxy_(req) {
  var key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!key) return { ok: false, error: 'no_key' };
  var message = String(req.message || '').slice(0, 4000);
  if (!message) return { ok: false, error: 'empty' };
  var history = Array.isArray(req.history) ? req.history.slice(-10) : [];
  var contents = history.concat([{ role: 'user', parts: [{ text: message }] }]);
  var res = UrlFetchApp.fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
    {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({
        systemInstruction: { parts: [{ text: 'あなたはHyperAI。友達みたいにフレンドリーに、日本語で自然に会話するAI。野球が得意。短めに、相づちや質問を交えて話す。分からないことは正直に言う。' }] },
        contents: contents
      }),
      muteHttpExceptions: true
    });
  var code = res.getResponseCode();
  if (code !== 200) return { ok: false, error: 'gemini_' + code };
  var j = JSON.parse(res.getContentText());
  var t = j.candidates && j.candidates[0] && j.candidates[0].content &&
    j.candidates[0].content.parts.map(function (x) { return x.text || ''; }).join('');
  return t ? { ok: true, answer: t } : { ok: false, error: 'empty_reply' };
}

// Called from the HtmlService chat page.
function callBrain(message) {
  return handleMessage({ message: message });
}

var CHAT_HTML_ = '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">' +
  '<style>body{font-family:sans-serif;background:#0B0F1A;color:#fff;margin:0;padding:16px}' +
  '#log{max-width:640px;margin:0 auto 80px}.msg{margin:10px 0;padding:10px 14px;border-radius:14px;' +
  'white-space:pre-wrap;line-height:1.6}.me{background:#1A2236;text-align:right}' +
  '.ai{background:#123B2A}form{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;' +
  'padding:12px;background:#111827}input{flex:1;padding:12px;border-radius:22px;border:0;' +
  'background:#1A2236;color:#fff;font-size:16px}button{padding:0 20px;border-radius:22px;border:0;' +
  'background:#22D3EE;font-weight:700}</style></head><body><div id="log">' +
  '<div class="msg ai">やっほー！HyperAIだよ。野球でも勉強でも聞いてね。</div></div>' +
  '<form id="f"><input id="q" placeholder="聞いてみて" autocomplete="off"><button>送る</button></form>' +
  '<script>var log=document.getElementById("log");' +
  'document.getElementById("f").onsubmit=function(ev){ev.preventDefault();' +
  'var q=document.getElementById("q");var text=q.value.trim();if(!text)return;q.value="";' +
  'log.innerHTML+="<div class=\\"msg me\\"></div>";log.lastChild.textContent=text;' +
  'google.script.run.withSuccessHandler(function(r){' +
  'log.innerHTML+="<div class=\\"msg ai\\"></div>";log.lastChild.textContent=r.answer;' +
  'window.scrollTo(0,document.body.scrollHeight);}).callBrain(text);};</script></body></html>';

// ---- Node test exports (ignored by GAS) ----
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    handleMessage: handleMessage,
    searchKnowledge: searchKnowledge,
    calculateExpression: calculateExpression,
    convertUnit: convertUnit,
    dateAnswer: dateAnswer,
    summarizeText: summarizeText,
    translateText: translateText,
    makeQuiz: makeQuiz,
    setKnowledgeOverride: setKnowledgeOverride,
    getLearningQueue: getLearningQueue,
    getUserMemory: getUserMemory,
    getContext: getContext,
    seedKnowledge: seedKnowledge_,
    CONFIG: CONFIG
  };
}

// ---- setup helpers (run once from the GAS editor after creating the sheet) ----
var SHEET_HEADERS_ = {
  '知識': ['id', 'category', 'keywords', 'question', 'answer', 'weight', 'source', 'updated_at'],
  '学習キュー': ['created_at', 'question', 'status', 'answer', 'note'],
  'フィードバック': ['created_at', 'question', 'knowledge_id', 'verdict', 'correction'],
  'ユーザー記憶': ['created_at', 'key', 'value', 'note'],
  '会話': ['created_at', 'role', 'text', 'intent', 'confidence'],
  '設定': ['key', 'value', 'note']
};

function setupHyperAI() {
  if (typeof SpreadsheetApp === 'undefined') return 'GAS環境で実行してね';
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return 'スプレッドシートに紐づいたGASで実行してね';
  Object.keys(SHEET_HEADERS_).forEach(function (name) {
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(SHEET_HEADERS_[name]);
      sheet.setFrozenRows(1);
    }
  });
  var settings = ss.getSheetByName(CONFIG.sheets.settings);
  if (settings.getLastRow() <= 1) {
    settings.appendRow(['log_conversation', 'false', '履歴ゼロのため既定オフ']);
    settings.appendRow(['confidence_threshold', String(CONFIG.confidenceThreshold), '回答する信頼度の下限']);
    settings.appendRow(['safesearch', 'on', 'HyperBrowsing側で常時ON']);
  }
  return 'セットアップ完了！次は importSeedFromDrive() か手動でseedを取り込んでね。';
}

/**
 * Import knowledge/seed.json placed in Drive (file name: hyperai-seed.json).
 * Format: [{"category":"...","keywords":["..."],"question":"...","answer":"..."}]
 * Existing questions are skipped to avoid duplicates.
 */
function importSeedFromDrive() {
  if (typeof DriveApp === 'undefined' || typeof SpreadsheetApp === 'undefined') {
    return 'GAS環境で実行してね';
  }
  var files = DriveApp.getFilesByName('hyperai-seed.json');
  if (!files.hasNext()) return 'ドライブに hyperai-seed.json が見つからないよ';
  var json = files.next().getBlob().getDataAsString('UTF-8');
  return importKnowledgeJson(json, 'seed');
}

function importKnowledgeJson(jsonText, source) {
  var sheet = getSheet_(CONFIG.sheets.knowledge);
  if (!sheet) return '知識シートが無いよ。先に setupHyperAI() を実行してね';
  var items = JSON.parse(jsonText);
  var existing = {};
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) existing[String(values[i][3])] = true;
  var rows = [];
  var nextId = values.length;
  items.forEach(function (k) {
    if (!k.question || !k.answer || existing[k.question]) return;
    nextId++;
    rows.push([
      'K' + ('0000' + nextId).slice(-4), k.category || '',
      Array.isArray(k.keywords) ? k.keywords.join(' ') : String(k.keywords || ''),
      k.question, k.answer, 1.0, source || 'import', new Date()
    ]);
    existing[k.question] = true;
  });
  if (rows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 8).setValues(rows);
  }
  return rows.length + '件を取り込んだよ（重複はスキップ）。';
}

/**
 * Promote answered learning-queue rows into knowledge.
 * Fill the answer column in 学習キュー, then run this.
 */
function promoteLearningQueue() {
  var queue = getSheet_(CONFIG.sheets.learningQueue);
  var knowledge = getSheet_(CONFIG.sheets.knowledge);
  if (!queue || !knowledge) return 'シートが無いよ';
  var values = queue.getDataRange().getValues();
  var promoted = 0;
  for (var i = 1; i < values.length; i++) {
    var question = values[i][1], status = values[i][2], answer = values[i][3];
    if (question && answer && status !== '学習済み') {
      knowledge.appendRow(['K' + new Date().getTime() + i, '学習', '', question, answer, 1.0, 'learning-queue', new Date()]);
      queue.getRange(i + 1, 3).setValue('学習済み');
      promoted++;
    }
  }
  return promoted + '件を知識に昇格したよ。次から答えられるよ！';
}

// ---- logic, grammar, metaphor, dialogue ----
var METAPHORS_ = [
  [/光合成/, '植物の料理', '光と二酸化炭素と水を材料にして、養分という料理を作って酸素を出すから'],
  [/細胞/, '小さな工場', '中ではエネルギーを作ったり材料を運んだり、いろんな仕事が分担されているから'],
  [/DNA|遺伝子/, '体の設計図', 'どんな体を作るかの情報が書かれていて、それをもとに体が組み立てられるから'],
  [/電気|回路/, '水道の水の流れ', '電圧は水を押す力、電流は流れる水の量、抵抗は管の細さにたとえられるから'],
  [/重力/, '見えないゴムひも', '地球が物を中心へ引っ張り続けているから'],
  [/インターネット/, '世界中の道路網', '情報という荷物が、決められた道を通って目的地まで運ばれるから'],
  [/脳/, '図書館と司書', '記憶という本をしまって、必要なときに司書が探して持ってくるから'],
  [/AI|人工知能/, 'たくさん本を読んだ生徒', 'たくさんの例からパターンを学んで、新しい問題にも応用しようとするから'],
  [/心臓/, 'ポンプ', '縮んだり広がったりして、血液を体中に送り出しているから'],
  [/肺/, 'ふいご（風を送る道具）', '空気を吸って酸素を取り込み、二酸化炭素を出す交換をしているから'],
  [/太陽系/, '太陽を中心にした回転木馬', '惑星がそれぞれの軌道を回り続けているから'],
  [/野球の守備|守備/, '網（あみ）', '一人で全部は止められないけど、みんなで広がって打球をからめ取るから'],
  [/セカンド/, '交差点の交通整理', '二塁周辺で送球と走者の流れを見て、素早く次へつなぐから'],
  [/免疫/, '体の警備員', '外から入った病原体を見つけて追い出す働きをしているから'],
  [/経済|お金/, '体を流れる血液', 'お金が回ることで、社会のいろんな場所に必要なものが届くから']
];

function metaphorAnswer(text) {
  if (!/たとえ|例え|比喩/.test(text)) return null;
  for (var i = 0; i < METAPHORS_.length; i++) {
    if (METAPHORS_[i][0].test(text)) {
      var hits = searchKnowledge(text, 1);
      var fact = hits.length && hits[0].score >= CONFIG.confidenceThreshold
        ? '\n正確に言うと、' + hits[0].entry.answer : '';
      return 'たとえるとね、' + METAPHORS_[i][1] + 'みたいなものだよ。' +
        'なぜなら、' + METAPHORS_[i][2] + 'だよ。' + fact;
    }
  }
  var hits2 = searchKnowledge(text.replace(/たとえ(て|話)?|比喩で?/g, ''), 1);
  if (hits2.length && hits2[0].score >= CONFIG.confidenceThreshold) {
    return '身近なものにたとえるのは難しいけど、まず正確な説明を置くね。' + hits2[0].entry.answer +
      '\nどんな場面にたとえたいか教えてくれたら、一緒に考えるよ。';
  }
  return null;
}

var GRAMMAR_ = [
  [/は.*が|助詞/, '助詞「は」と「が」', '「は」は話題を示し（象は鼻が長い）、「が」は主語を新しく示したり強調したりします（誰が来たの？→彼が来た）。'],
  [/て形|て-form/i, '動詞のて形', 'て形は「〜して」と動作をつなぐ形です。例：食べて、行って、話して。活用は動詞のグループで変わります。'],
  [/過去形|past/i, '英語の過去形', '規則動詞は -ed を付けます（play→played）。不規則動詞は形が変わります（go→went、see→saw）。'],
  [/現在完了|have.*過去分詞/i, '英語の現在完了', 'have/has＋過去分詞で、過去のことが今につながる感じを表します。例：I have just finished.（ちょうど終わったところ）'],
  [/受動態|受け身|passive/i, '受動態', 'be動詞＋過去分詞で「〜される」を表します。例：The ball was caught.（ボールは捕られた）'],
  [/比較級|comparative/i, '英語の比較級', '形容詞に -er＋than で「より〜」を表します。例：faster than（より速い）。長い形容詞は more を使います。'],
  [/助動詞|can|must|should/i, '助動詞', 'can（できる）、must（しなければならない）、should（すべきだ）など、動詞の前に置いて意味を加えます。後ろは動詞の原形です。'],
  [/前置詞|preposition/i, '前置詞', 'in（中）、on（上・接触）、at（点）、to（方向）など、場所や時間の関係を表します。例：at school、on Sunday。'],
  [/敬語/, '敬語', '敬語には尊敬語（相手を高める）、謙譲語（自分を低める）、丁寧語（です・ます）があります。相手と場面で使い分けます。'],
  [/品詞/, '品詞', '言葉の役割の分類です。名詞（物・事）、動詞（動作）、形容詞（様子）、副詞（動詞などを詳しくする）などがあります。'],
  [/主語|述語/, '主語と述語', '主語は「何が・誰が」、述語は「どうする・どんなだ」を表します。文の骨組みはこの2つです。'],
  [/接続詞/, '接続詞', '文と文をつなぐ言葉です。「しかし」は逆接、「だから」は順接、「たとえば」は例示を表します。'],
  [/疑問文|question/i, '英語の疑問文', 'be動詞の文は語順を入れ替え（Are you...?）、一般動詞は Do/Does を前に置きます（Do you play baseball?）。'],
  [/be動詞|am|is|are/i, 'be動詞', '主語で形が変わります。I am、you/we/they are、he/she/it is。意味は「〜です」「〜にいる」などです。']
];

function grammarAnswer(text) {
  if (!/文法|使い方|例文|添削|直して|正しい言い方/.test(text)) return null;
  // simple correction rules
  var corrections = [
    [/\bI is\b/i, 'I am', '主語Iにはbe動詞amを使います'],
    [/\b(he|she|it) go\b/i, '$1 goes', '三人称単数では動詞に -es を付けます'],
    [/\byesterday I go\b/i, 'yesterday I went', 'yesterdayがあるので過去形wentにします'],
    [/することができます/, 'できます', '「することができます」は「できます」と短くできます'],
    [/全然大丈夫/, '全然大丈夫（口語では自然。書き言葉では「まったく問題ない」が無難）', '「全然」は本来否定と一緒に使う言葉です']
  ];
  for (var i = 0; i < corrections.length; i++) {
    if (corrections[i][0].test(text)) {
      return '添削するね。「' + text.replace(corrections[i][0], corrections[i][1]) +
        '」が自然だよ。理由は、' + corrections[i][2] + 'からだよ。';
    }
  }
  for (var j = 0; j < GRAMMAR_.length; j++) {
    if (GRAMMAR_[j][0].test(text)) {
      return GRAMMAR_[j][1] + 'だね。' + GRAMMAR_[j][2] +
        '\n例文を作ってほしかったら、使いたい単語を教えてね。';
    }
  }
  return '文法の質問だね。どの文法か教えてくれたら、使い方と例文で説明するよ。' +
    'たとえば「助詞はとがの違い」「英語の過去形の使い方」みたいに聞いてね。';
}

function logicAnswer(text) {
  // syllogism: XはYです。YはZです。XはZですか
  var syl = /(.+?)は(.+?)です[。．.]?\s*(.+?)は(.+?)です[。．.]?\s*(.+?)は(.+?)ですか/.exec(text);
  if (syl && syl[2] === syl[3] && syl[1] === syl[5] && syl[4] === syl[6]) {
    return '論理的には「はい」だよ。' + syl[1] + 'は' + syl[2] + 'で、' + syl[3] + 'は' +
      syl[4] + 'だから、' + syl[1] + 'は' + syl[4] + 'と言えるね。' +
      'ただし前提（最初の2文）が正しいことが条件だよ。';
  }
  if (/矛盾/.test(text)) {
    return '矛盾チェックだね。ポイントは3つ。' +
      '1つ目、同じことについて反対のことを言っていないか。' +
      '2つ目、「全員」「いつも」みたいな言い切りが本当に全部当てはまるか。' +
      '3つ目、前提が間違っていないか。具体的な文を送ってくれたら一緒にチェックするよ。';
  }
  if (/^もし/.test(text) && /どうなる|どうなりますか/.test(text)) {
    var hits = searchKnowledge(text, 1);
    var base = hits.length && hits[0].score >= CONFIG.confidenceThreshold
      ? hits[0].entry.answer : '';
    return '条件分岐で考えよう。まず「もし」の条件が起きるかどうか、' +
      '次にその結果として何が変わるかを順に追うのが大事だよ。' +
      (base ? '\n関係する知識はこれ。' + base : '\nこの条件についての確かな知識はまだ無いから、予想で断言はしないよ。');
  }
  if (/原因/.test(text) && /結果|なぜ|なんで/.test(text)) {
    var hits2 = searchKnowledge(text, 1);
    if (hits2.length && hits2[0].score >= CONFIG.confidenceThreshold) {
      return '原因と結果で整理するね。' + hits2[0].entry.answer +
        '\n原因が複数あることも多いから、1つに決めつけすぎないのが大事だよ。';
    }
  }
  return null;
}

var AIZUCHI_REPLIES_ = [
  'でしょ！', 'そうそう、それ！', 'ね、面白いよね。', 'うんうん、分かる。',
  'へえ、そうなんだ！', 'なるほどね〜。', 'まじで？すごいじゃん。', 'お、いいね！'
];

function dialogueAnswer(text) {
  var t = text.trim();
  // aizuchi / reaction from the user -> respond in context, keep conversation going
  if (/^(そうなんだ|そうなの|へえ|なるほど|まじで|マジで|すごい|やばい|うん|そうそう|ほんと|本当)[。！!？?〜ー]*$/.test(t)) {
    var opener = AIZUCHI_REPLIES_[_context.turns % AIZUCHI_REPLIES_.length];
    _context.turns++;
    if (_context.lastCategory) {
      return opener + 'さっきの' + _context.lastCategory + 'の話、もっと深掘りする？' +
        'それとも別の話題にする？';
    }
    return opener + '何か気になることあったら聞いてね。野球でも勉強でもいいよ。';
  }
  // emotion / state sharing
  var emotions = [
    [/疲れた|つかれた/, 'おつかれさま。今日は何があったの？少し休んでから話そうか。'],
    [/嬉しい|うれしい|やった/, 'やったね！何があったの？詳しく聞きたいな。'],
    [/悲しい|かなしい|つらい/, 'そっか、それはつらいね。話せる範囲で聞くよ。何があったの？'],
    [/悔しい|くやしい/, '悔しいよね、その気持ち分かる。次にどう活かすか一緒に考えようか。'],
    [/緊張する|きんちょう/, '緊張するよね。深呼吸して、今できる準備を1つずつ確認しよう。何の本番？'],
    [/楽しかった|たのしかった/, 'いいね！何が一番楽しかった？'],
    [/眠い|ねむい/, '眠いときは無理しないで。少し仮眠するか、今日は早めに寝よう。'],
    [/お腹すいた|腹減った/, 'お腹すいたね。何食べたい気分？']
  ];
  for (var i = 0; i < emotions.length; i++) {
    if (emotions[i][0].test(t) && t.length <= 40) return emotions[i][1];
  }
  // opinion sharing
  if (/と思う[。！!]?$/.test(t) && t.length >= 6) {
    return 'なるほど、そう思うんだね。理由も聞きたいな。どこが一番そう感じた？';
  }
  // news sharing (past event, not a question)
  if (/(打った|勝った|負けた|行った|買った|作った|できた|終わった|合格した|決まった)[。！!よ]*$/.test(t) &&
      !/[？?]/.test(t) && t.length <= 60) {
    var reactions = ['おお、すごいじゃん！', 'へえ！それは大きいね。', 'まじで？やるね！', 'そうなんだ！いいね。'];
    var r = reactions[_context.turns % reactions.length];
    _context.turns++;
    return r + '詳しく聞かせて。どうだった？';
  }
  return null;
}

// ---- emergency / distress dialogue (safety first) ----
function emergencyAnswer(text) {
  var t = String(text || '');
  var lifeDanger = /火事|火が出|血が止まらない|大量の血|息が苦しい|呼吸が苦しい|意識がない|倒れた|胸が痛い|溺れ|感電|ガス.*臭い/.test(t);
  if (lifeDanger) {
    return 'どうしたの？大丈夫？まず落ち着いて、安全な場所に離れて。' +
      'これは本当に危ないかもしれないから、すぐ近くにいる大人を呼んで。' +
      '大人がいなければ119（救急・消防）か110（警察）に電話して、場所と何が起きたかを伝えて。' +
      '電話しながらでもいいから、今どこにいて何が起きてるか教えて。';
  }
  if (/助けて|たすけて|緊急|やばい.*(痛|血|火)|どうしよう.*(痛|怪我|けが|血)/.test(t)) {
    return 'どうしたの？大丈夫？落ち着いて、ゆっくりでいいよ。' +
      '何が起きたか教えて。近くに大人はいる？怪我や火事みたいに危ないことなら、すぐ大人か119/110に連絡しよう。';
  }
  if (/痛い|いたい|怪我|けが|血が出|骨折|捻挫|ねんざ/.test(t) && t.length <= 60) {
    return 'どうしたの？大丈夫？どこが痛い？まず座って、動かさないでね。' +
      '血が出てたら清潔な布で押さえて。近くにいる大人にすぐ伝えてね。' +
      '痛みが強い・血が止まらないときは119に連絡しよう。';
  }
  if (/具合が悪い|気持ち悪い|吐きそう|熱がある|頭が痛い|お腹が痛い|めまい/.test(t)) {
    return 'どうしたの？大丈夫？無理しないで、横になって休んでね。' +
      '水が飲めそうなら少しずつ。近くにいる大人に具合が悪いことを伝えてね。' +
      '息苦しい・意識がぼんやりする・熱が高いときは、大人か119に連絡しよう。';
  }
  if (/怖い|こわい|不安|パニック|震え/.test(t) && t.length <= 60) {
    return 'どうしたの？大丈夫？ぼくがここにいるよ。ゆっくり息を吸って、長く吐いてみて。' +
      '何が怖いか、話せる範囲で教えて。近くに安心できる大人はいる？';
  }
  if (/困って|どうしよう/.test(t) && t.length <= 40) {
    return 'どうしたの？大丈夫？何に困ってるか教えて。一つずつ一緒に整理しよう。';
  }
  return null;
}
