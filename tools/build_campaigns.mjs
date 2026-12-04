import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED_OBS = process.env.CBR_SEED_OBS ?? '';
const SEED_DOCS = process.env.CBR_SEED_DOCS ?? '';
const OUT_DIR = path.join(ROOT, 'data/campaigns');

const CAMPAIGNS = [
  {
    id: 'jpy-carry-2024',
    title: '2024 日元套息交易逆转',
    subtitle: '跨市场去杠杆与全球权益剧震',
    as_of: '2024-08-05T18:00:00+08:00',
    date: '2024-08-05',
    window_start: '2024-06-20',
    tag: '推荐首关',
    difficulty: '标准协同',
    narrative:
      '日本央行意外鹰派加息叠加美国就业数据走弱，引发全球日元套息交易集中平仓。日经单日暴跌、VIX 飙升，离岸人民币与港股承受显著跨境流动性外溢压力。',
    suggested_prompts: [
      '日元套息平仓是如何通过波动率与汇率渠道传导至国内权益市场的？',
      '监管主体与投资主体在本时点的核心分歧是什么？',
    ],
  },
  {
    id: 'fed-hike-2022',
    title: '2022 美联储激进加息与地缘震荡',
    subtitle: '美债利率上行与跨境资本外流压力',
    as_of: '2022-03-16T18:00:00+08:00',
    date: '2022-03-16',
    window_start: '2022-02-01',
    tag: '利率冲击',
    difficulty: '深度研判',
    narrative:
      '美联储开启自 2018 年以来首次加息周期，叠加俄乌冲突推升全球避险情绪与大宗商品通胀，中美利差收窄，跨境资金流动与离岸市场波动显著放大。',
    suggested_prompts: [
      '中美利差收窄对机构主体外债展期与融资成本的影响有多大？',
      '对比 2020 年疫情冲击，本轮压力的主导维度有何不同？',
    ],
  },
  {
    id: 'covid-liquidity-2020',
    title: '2020 全球疫情美元流动性危机',
    subtitle: '全市场抛售与现金为王冲击',
    as_of: '2020-03-19T18:00:00+08:00',
    date: '2020-03-19',
    window_start: '2020-02-03',
    tag: '极端压力',
    difficulty: '全维度共振',
    narrative:
      '新冠疫情全球蔓延触发美股十天四次熔断，美元流动性极度紧缺，股债汇商同步承压，系统性压力指数突破历史高位分位。',
    suggested_prompts: [
      '当前 CFSI 六个维度中哪些已经越过 90% 历史高位阈值？',
      '为什么监管、机构、投资者三主体在极端危机下仍存在偏好差异？',
    ],
  },
  {
    id: 'cny-break7-2019',
    title: '2019 离岸人民币汇率破“7”',
    subtitle: '汇率关键关口突破与预期重定价',
    as_of: '2019-08-05T18:00:00+08:00',
    date: '2019-08-05',
    window_start: '2019-06-20',
    tag: '汇率关口',
    difficulty: '汇率传导',
    narrative:
      '外部关税摩擦升级背景下，在岸与离岸人民币汇率双双跌破 7.0 整数关口，引发跨境资金短线流出与汇市波动率快速抬升。',
    suggested_prompts: [
      '离岸与在岸汇差走阔对跨境融资主体的直接风险敞口在哪里？',
      '知识库中有哪些历史稳汇率政策先例可供参考？',
    ],
  },
  {
    id: 'trade-friction-2018',
    title: '2018 中美贸易摩擦升级',
    subtitle: '关税清单落地与外部不确定性冲击',
    as_of: '2018-06-19T18:00:00+08:00',
    date: '2018-06-19',
    window_start: '2018-05-04',
    tag: '政策冲击',
    difficulty: '文本+数值',
    narrative:
      '中美贸易关税清单密集公布，市场风险偏好骤降，A 股与港股同步回调，政策新闻文本情绪与金融市场时序出现显著共振。',
    suggested_prompts: [
      '政策新闻文本在本时点提供了哪些数值指标尚未完全反映的增量信号？',
      '投资主体应如何根据 5 日预测窗口调整组合尾部风险预算？',
    ],
  },
];

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const obsBuckets = Object.fromEntries(CAMPAIGNS.map((c) => [c.id, []]));
  const docBuckets = Object.fromEntries(CAMPAIGNS.map((c) => [c.id, []]));
  const sparklines = Object.fromEntries(CAMPAIGNS.map((c) => [c.id, []]));

  if (fs.existsSync(SEED_OBS)) {
    const rl = readline.createInterface({
      input: fs.createReadStream(SEED_OBS, 'utf8'),
      crlfDelay: Infinity,
    });
    for await (const line of rl) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      const d = String(row.obs_date).slice(0, 10);
      for (const c of CAMPAIGNS) {
        if (d >= c.window_start && d <= c.date && String(row.release_time) <= c.as_of) {
          obsBuckets[c.id].push(line);
          if (row.series_id === 'market.global.vix' || row.series_id === 'market.cn_equity.csi300') {
            sparklines[c.id].push({ date: d, series_id: row.series_id, value: Number(row.value) });
          }
        }
      }
    }
  }

  if (fs.existsSync(SEED_DOCS)) {
    const rl = readline.createInterface({
      input: fs.createReadStream(SEED_DOCS, 'utf8'),
      crlfDelay: Infinity,
    });
    for await (const line of rl) {
      if (!line.trim()) continue;
      const doc = JSON.parse(line);
      const pub = String(doc.publish_time).slice(0, 10);
      for (const c of CAMPAIGNS) {
        if (pub >= c.window_start && pub <= c.date && docBuckets[c.id].length < 40) {
          docBuckets[c.id].push(line);
        }
      }
    }
  }

  const manifest = [];
  for (const c of CAMPAIGNS) {
    const dir = path.join(OUT_DIR, c.id);
    fs.mkdirSync(dir, { recursive: true });
    const obsContent = obsBuckets[c.id].join('\n') + (obsBuckets[c.id].length ? '\n' : '');
    const docsContent = docBuckets[c.id].join('\n') + (docBuckets[c.id].length ? '\n' : '');
    fs.writeFileSync(path.join(dir, 'obs.jsonl'), obsContent, 'utf8');
    fs.writeFileSync(path.join(dir, 'docs.jsonl'), docsContent, 'utf8');

    const vixPts = sparklines[c.id]
      .filter((p) => p.series_id === 'market.global.vix')
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-24)
      .map((p) => ({ date: p.date, value: p.value }));

    manifest.push({
      ...c,
      obs_count: obsBuckets[c.id].length,
      docs_count: docBuckets[c.id].length,
      sparkline: vixPts,
      obs_sha256: crypto.createHash('sha256').update(obsContent).digest('hex').slice(0, 16),
      docs_sha256: crypto.createHash('sha256').update(docsContent).digest('hex').slice(0, 16),
    });
  }

  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('Built 5 real historical crisis campaigns:');
  for (const m of manifest) {
    console.log(
      ` - ${m.id} (${m.date}): obs=${m.obs_count}, docs=${m.docs_count}, sparkline=${m.sparkline.length}`,
    );
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
