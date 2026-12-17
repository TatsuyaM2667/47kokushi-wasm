# 四十七国志

ブラウザで遊べる戦略シミュレーションです。11のシナリオがあり、どれも同じルール（内政・徴兵・研究・体制・インフラと兵站・外交・隣接攻撃・無条件降伏）で遊べます。

- **列島統一（2027年）**：47都道府県・1,741市区町村を取り合う。
- **欧州の嵐（1939年9月1日）**：ポーランド侵攻前夜の実際の国境。オストマルク（旧オーストリア）、ベーメン・メーレン保護領、スロバキア、ダンツィヒ自由市、メーメル地方まで。史実イベントあり。
- **現代欧州**：今日の国境と州（45か国・736州）。
- **世界大戦前夜（1939年）**：植民地帝国の時代の全世界（170か国・2,590州）。史実イベントあり。
- **現代世界**：今日の全世界（183か国・2,522州）。
- **中世・近世ヨーロッパ（6つの年代）**：ビザンツ帝国の最盛期（1000年）、十字軍の時代（1200年）、百年戦争とオスマンの台頭（1400年）、カール5世とハプスブルク家（1530年）、ウェストファリア体制（1650年）、ウィーン体制とドイツ連邦（1815年）。

シミュレーションは AssemblyScript → WebAssembly の1つのエンジンです。欧州・世界は国を「勢力」、州を「町」として、地図データからエンジン用のデータを生成し、シナリオごとの Wasm にしています（`scripts/build-engines.mjs`）。

地図は日本も欧州も Three.js（WebGL）の自前3D戦域マップで描いています（タイル地図や外部地図サービスは使いません）。

> 非公式のファンメイド作品です。

## できること

- 傾けて回せる3D地図：押し出した陸地、波打つ海、勢力境界・自軍前線の発光線、国名／県名ラベル、遠景の雲
- 3D兵士の隊列・戦車・県庁（首都）の街並みと、**実際の旗**を掲げた3D旗・兵力札
- 出陣命令の攻撃矢印と行進する部隊（海路は艦船）、旋回する戦闘機
- 砲弾の弾道、着弾の閃光・火球・衝撃波・黒煙、カメラ揺れ、占領地が新しい色に染まる演出。演出の後に戦果報告
- 旗：47都道府県旗、1939年当時の国旗（ドイツ国、イタリア王国、スペイン国など）、与党と党旗、現代の国旗、州旗（独・墺・瑞・蘭・白・伊・西・英4地域など）
- HOI4／Civilization 風の画面：国旗付きの上部バー、資源アイコン、真鍮枠のパネル、旗で選ぶシナリオ・国選択
- 重い端末では自動で画質（ブルーム・解像度）を下げる
- タイトル画面は静的HTMLで即座に表示し、エンジンと地図は裏で読み込む

## データ出典

ゲームはこのサイト内のファイルだけを配信します。実行時に外部APIや地図サービスへは一切アクセスしません。

- 日本の行政界：国土交通省 国土数値情報 行政区域データ（N03、CC BY 4.0）。人口：総務省 国勢調査（machi-report 整理）。
- 1939年の国境：[CShapes 2.0](https://icr.ethz.ch/data/cshapes/)（Schvitz, Rüegger, Girardin, Cederman, Weidmann, Gleditsch）**CC BY-NC-SA 4.0**。`public/data/europe-1939.json` はこれを加工した派生データなので、同じ CC BY-NC-SA 4.0 です（非営利のみ）。
- 欧州の州・現代の国境：Natural Earth 10m admin-0 / admin-1（パブリックドメイン）。
- 旗：npm の `region-flags`（パブリックドメイン確認済み）と、Wikimedia Commons の静的ファイル（一度だけ取り込んでリポジトリに同梱）。ファイルごとの出典は `public/data/flags.json`、ゲーム内の「旗と地図の出典」で一覧できます。
- 鉄道：国土数値情報 鉄道データ N02-23（国土交通省、CC BY 4.0）のJR在来線・新幹線を簡略化（`scripts/build-rail.mjs`）。高速道路は県庁所在地を結ぶ自作の概略線。
- 地形：国土地理院 標高タイル（DEM、ズーム7）を0.02度間隔のグリッドにして同梱（`scripts/build-dem.mjs`）。起伏は約5倍に強調。
- 中世・近世ヨーロッパ（1000・1200・1400・1530・1650・1815年）の国境：[aourednik/historical-basemaps](https://github.com/aourednik/historical-basemaps) **GPL-3.0**。年代別 GeoJSON を一度だけ取り込み、現代欧州の州（Natural Earth admin-1）の中心で持ち主を決める（`scripts/build-medieval.mjs`）。`public/data/medieval-*.json` はその派生データなので GPL-3.0。神聖ローマ帝国などが1つの塊になっている年代は、手書きの表で諸侯に分ける（近似）。
- 中世・近世の旗・紋章：手元の旗と Wikimedia Commons の静的ファイル（一度だけ取得、`public/flags/hist/`）。見つからない国は名前から決まる架空の紋章旗（`public/flags/gen/`、実在の紋章ではない）。どれも同梱なので完全オフラインで動く。
- 欧州・世界の地形：Mapzen Terrain Tiles（Terrarium 形式、SRTM・GMTED2010・ETOPO1 ほか）を一度だけ取り込みグリッド化（`scripts/build-dem-world.mjs`）。
- 欧州・世界の都市と鉄道：Natural Earth 10m populated places / railroads（パブリックドメイン、`scripts/build-world-extras.mjs`）。世界の名所は手で選んだ61か所。
- 全国の名所：国土数値情報 観光資源 P12-14（国土交通省）の13,290件を名称で種類分け（`scripts/build-landmarks.mjs`）。

### 1939年の地図の作り方

CShapes は「主権国家の継続」を記録するため、1939年9月時点でもオーストリアやチェコスロバキアが独立国のまま残っています。HOI4 のような実効支配の地図にするため、`scripts/build-maps.mjs` で次のように組み立て直しています。

- CShapes の1939-09-01時点のポリゴンを Natural Earth の州と重ね合わせ（mapshaper `-union`）、州単位に分割
- チェコスロバキア残部 → ボヘミア・モラビア（ドイツ保護領）／スロバキア／カルパト・ウクライナ（ハンガリー）
- オーストリア → オストマルク（初期所有者ドイツ）、アルバニア → 初期所有者イタリア
- ダンツィヒ自由市は1938年8月までの CShapes ポリゴン（境界は1939年9月まで不変）を優先
- メーメル地方はネマン川以北〜北緯55.88度の範囲をドイツ領に
- 州の名前は現代の行政区画（Natural Earth）のもので、1939年当時の行政区画名ではありません

### 地図と旗の再生成

```sh
node scripts/build-maps.mjs
```

Natural Earth と CShapes の一括配布ファイルを `.cache/maps/` に落とし、`public/data/europe-*.json` と `public/flags/` を作ります。旗は取り込み済みのファイルを再取得しません。

## オフラインで遊ぶ

- **Web版**：一度開くと、ゲーム本体（地図データ・エンジン）が端末に保存され、次からは通信なしでも起動できます。旗や家紋も含めて全部保存するには、ゲーム内メニューの「オフライン用にすべて保存」を押してください。
- **セーブの引き継ぎ（Web版）**：セーブは端末に残り、月を進めたときと画面を離れたときに Cloudflare D1 にも送られます。別の端末では「つづきから」で引き継ぎコードを入れると続きを遊べます。通信できないときは端末のセーブだけで動きます。デスクトップ版のセーブは端末だけに残ります。
- **デスクトップ版**：すべてのファイルをアプリに同梱しているので、最初から通信不要です。

## デスクトップ版（Chimera Linux / Arch Linux）

Tauri（WebKitGTK）で Web 版をそのまま動かします。

```sh
# Chimera Linux
doas apk add webkitgtk-devel gtk+3-devel libsoup-devel librsvg-devel
# Arch Linux
sudo pacman -S --needed webkit2gtk-4.1 gtk3 libsoup3 librsvg rust nodejs npm

npm ci
npm run app:build                          # src-tauri/target/release/kokushi47
PREFIX="$HOME/.local" sh packaging/install.sh   # 自分だけ（アプリランチャーに「四十七国志」が出る）
doas sh packaging/install.sh                    # 全ユーザー（/usr/local）
```

Arch Linux は `cd packaging/arch && makepkg -si` でもパッケージにできます。

## 開発

```sh
npm install
npm run dev       # WasmをビルドしてVite開発サーバーを起動
```

Wasmだけ再ビルドする場合：

```sh
npm run build:wasm
```

テスト・型チェック：

```sh
npm test
npm run typecheck
```

## ビルド

```sh
npm run build
```

`npm run build` は次の2段階です。

1. `asc engine/main.ts --outFile public/engine.wasm ...` で AssemblyScript を Wasm にコンパイル
2. `vite build` で `dist/` に静的サイトを生成

## Cloudflare Pages へのデプロイ

### Git 連携の場合

1. Cloudflare Pages でこのリポジトリを接続する
2. ビルド設定を以下のようにする

| 項目                   | 値                   |
| ---------------------- | -------------------- |
| Build command          | `npm run build`      |
| Build output directory | `dist`               |
| Node.js version        | `20` 以上（22 推奨） |

### Wrangler から直接デプロイする場合

```sh
npm install
npm run build
npx wrangler d1 migrations apply kokushi47-saves --remote   # 初回と migrations/ を足したとき
npx wrangler pages deploy dist
```

セーブの API も手元で試すときは、`npx wrangler d1 migrations apply kokushi47-saves --local` のあと `npx wrangler pages dev dist` を使います（`vite` の開発サーバーには API がありません）。

`wrangler.toml` に `pages_build_output_dir = "dist"` を指定済みです。

## 構成

```text
engine/        シミュレーション（AssemblyScript → Wasm）。data.ts・realdata.ts は日本のデータ
src/
  main.ts      画面・操作（タイトル、シナリオ選択、HUD、パネル）
  war3d.ts     3D戦域マップ（地形・境界・3D部隊・旗アトラス・戦闘演出）
  scenarios.ts 欧州・世界シナリオの地図データ
  history.ts   1939年の史実イベント（エンジンの event 呼び出しになり、セーブに残る）
  engine.ts    Wasm ローダーとセーブ／リプレイ
  country-label.ts 国名の大きさ・向き・曲がりを領土の形から決める
  tint.ts      紋と背景の色替え
  cloud.ts     セーブを Cloudflare と揃える（引き継ぎコード、食い違いの扱い）
  map.ts       勢力色
  ui.css       画面のスタイル
scripts/
  build-maps.mjs    欧州の地図データと旗の生成（API不使用）
  build-engines.mjs 欧州・世界のエンジン用データを生成し、public/engine-<シナリオ>.wasm を作る
  build-shinmon.mjs 神紋・寺紋の一覧（社寺と紋の対応はこの中の表）
  generate-data.py  日本の実人口・行政界・隣接データの生成
functions/api/save.js  セーブの API（Cloudflare Pages Functions ＋ D1）
migrations/    D1 の表
public/data/   地図データと旗の出典
public/flags/  旗画像
```

## 遊び方の概要

- 毎月、行動力を使ってコマンドを実行し、「月を進める」を押します。
- 出陣は相手の町を選び、兵の数を決めて予約します。月末に合戦が解決します。
- 4年ごとに知事選があり、地元の支持が50%を切ると終わりです。
- 全ての町を取れば天下統一。10年・20年モードは期限時の順位も評価されます。
- 「国旗」の欄で、旗を家紋・神紋・寺紋・歴史の旗から選び、紋と背景の色を変えられます。
- 旗は種類と時代（中世まで〜第一次・第二次世界大戦〜現代）で絞り込めます。時代は旗の名前に書かれた年から決めています（`src/flag-era.ts`）。旗を集め直すのは `node scripts/build-heraldry.mjs`（`OFFLINE=1` で取得済みの分だけ）。
- 出陣の見込みは兵力などの強さの比で決まります：1.5倍で約77%、2倍で約89%（ほぼ確実）、3倍で約96%。前からのセーブは、過去の月の結果を変えずに、続きからこのルールになります。
- 県名と旗の変更は表示用のローカル設定で、セーブ／リプレイには含まれません。

## ライセンス / 注意

オリジナルの『47国志』（AMIX / トミナガハルキ）とは関係ありません。商標・著作権はそれぞれの権利者に帰属します。

## 音

- BGM：`public/bgm/` の mp3（`src/audio.ts` の `TRACKS`）をループ再生。第三者の録音なので Git には含めない（`.gitignore`）。手元で `public/bgm/` に置いてからビルドする。
- 効果音：Web Audio で合成（音源ファイルなし）。砲撃・爆発・爆撃機・艦砲・占領・月送り・重要な報せ・勝敗・クリック。
- 設定（オン/オフ・音量・曲）はメニューまたはタイトルの「音の設定」から。この端末だけに保存し、既定はどちらもオフ。
