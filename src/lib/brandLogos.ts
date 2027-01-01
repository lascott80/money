const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

// Cache domains that returned 404 in this session to avoid flicker on re-renders
export const failedLogoDomains = new Set<string>();

export function normalizeClientDomain(raw?: string | null): string {
  if (!raw) return '';
  let val = raw.trim().toLowerCase();
  if (!val) return '';
  if (val === 'none' || val === 'off') return 'none';

  val = val.replace(/^https?:\/\//, '');
  val = val.split(/[/?#]/)[0] || '';
  val = val.replace(/:\d+$/, '');
  val = val.replace(/^www\./, '');
  val = val.replace(/\.+$/, '');

  return DOMAIN_RE.test(val) && !/^\d+(?:\.\d+)+$/.test(val) ? val : '';
}

export function getLogoUrl(domain: string): string {
  return `/api/logos/${encodeURIComponent(domain)}`;
}

interface BrandRule {
  domain: string;
  patterns: RegExp[];
}

export const POPULAR_BANKS: Array<{ label: string; domain: string }> = [
  { label: 'Chase', domain: 'chase.com' },
  { label: 'Bank of America', domain: 'bankofamerica.com' },
  { label: 'Wells Fargo', domain: 'wellsfargo.com' },
  { label: 'Capital One', domain: 'capitalone.com' },
  { label: 'Amex', domain: 'americanexpress.com' },
  { label: 'Citi', domain: 'citi.com' },
  { label: 'Discover', domain: 'discover.com' },
  { label: 'Ally', domain: 'ally.com' },
  { label: 'SoFi', domain: 'sofi.com' },
  { label: 'Fidelity', domain: 'fidelity.com' },
  { label: 'Schwab', domain: 'schwab.com' },
  { label: 'Vanguard', domain: 'vanguard.com' },
  { label: 'USAA', domain: 'usaa.com' },
  { label: 'Navy Federal', domain: 'navyfederal.org' },
  { label: 'Apple Card', domain: 'apple.com' },
];

const BANK_RULES: BrandRule[] = [
  { domain: 'chase.com', patterns: [/\bchase\b/, /\bjpmorgan\b/, /\bsapphire\b/, /\bfreedom\s+(flex|unlimited)\b/] },
  { domain: 'bankofamerica.com', patterns: [/\bbank\s+of\s+america\b/, /\bbofa\b/, /\bboa\b/] },
  { domain: 'wellsfargo.com', patterns: [/\bwells\s*fargo\b/, /\bbilt\b/] },
  { domain: 'capitalone.com', patterns: [/\bcapital\s*one\b/, /\bcap\s*one\b/, /\bventure\s*x?\b/, /\bquicksilver\b/, /\bsavor\b/] },
  { domain: 'americanexpress.com', patterns: [/\bamerican\s*express\b/, /\bamex\b/] },
  { domain: 'citi.com', patterns: [/\bciti\b/, /\bcitibank\b/, /\bciticard\b/] },
  { domain: 'discover.com', patterns: [/\bdiscover\b/] },
  { domain: 'usbank.com', patterns: [/\bu\.?s\.?\s*bank\b/, /\busbank\b/] },
  { domain: 'pnc.com', patterns: [/\bpnc\b/] },
  { domain: 'td.com', patterns: [/\btd\s*bank\b/] },
  { domain: 'truist.com', patterns: [/\btruist\b/, /\bbb&t\b/, /\bsuntrust\b/] },
  { domain: 'ally.com', patterns: [/\bally\b/] },
  { domain: 'sofi.com', patterns: [/\bsofi\b/] },
  { domain: 'marcus.com', patterns: [/\bmarcus\b/, /\bgoldman\s*sachs\b/] },
  { domain: 'usaa.com', patterns: [/\busaa\b/] },
  { domain: 'navyfederal.org', patterns: [/\bnavy\s*fed(?:eral)?\b/, /\bnfcu\b/] },
  { domain: 'penfed.org', patterns: [/\bpenfed\b/] },
  { domain: 'becu.org', patterns: [/\bbecu\b/] },
  { domain: 'alliantcreditunion.org', patterns: [/\balliant\b/] },
  { domain: 'schwab.com', patterns: [/\bschwab\b/, /\bcharles\s*schwab\b/] },
  { domain: 'fidelity.com', patterns: [/\bfidelity\b/] },
  { domain: 'vanguard.com', patterns: [/\bvanguard\b/] },
  { domain: 'robinhood.com', patterns: [/\brobinhood\b/] },
  { domain: 'etrade.com', patterns: [/\be\*?trade\b/] },
  { domain: 'morganstanley.com', patterns: [/\bmorgan\s*stanley\b/] },
  { domain: 'ml.com', patterns: [/\bmerrill\b/] },
  { domain: 'wealthfront.com', patterns: [/\bwealthfront\b/] },
  { domain: 'betterment.com', patterns: [/\bbetterment\b/] },
  { domain: 'm1.com', patterns: [/\bm1\s*finance\b/] },
  { domain: 'interactivebrokers.com', patterns: [/\bibkr\b/, /\binteractive\s*brokers\b/] },
  { domain: 'coinbase.com', patterns: [/\bcoinbase\b/] },
  { domain: 'apple.com', patterns: [/\bapple\s*(card|cash|savings)\b/] },
  { domain: 'barclaysus.com', patterns: [/\bbarclays?\b/] },
  { domain: 'synchrony.com', patterns: [/\bsynchrony\b/] },
  { domain: 'regions.com', patterns: [/\bregions\b/] },
  { domain: '53.com', patterns: [/\bfifth\s*third\b/, /\b5\/3\b/] },
  { domain: 'huntington.com', patterns: [/\bhuntington\b/] },
  { domain: 'key.com', patterns: [/\bkey\s*bank\b/] },
  { domain: 'citizensbank.com', patterns: [/\bcitizens\s*bank\b/] },
  { domain: 'mtb.com', patterns: [/\bm&t\b/] },
  { domain: 'bmo.com', patterns: [/\bbmo\b/] },
  { domain: 'hsbc.com', patterns: [/\bhsbc\b/] },
  { domain: 'santanderbank.com', patterns: [/\bsantander\b/] },
  { domain: 'chime.com', patterns: [/\bchime\b/] },
  { domain: 'paypal.com', patterns: [/\bpaypal\b/] },
  { domain: 'venmo.com', patterns: [/\bvenmo\b/] },
  { domain: 'cash.app', patterns: [/\bcash\s*app\b/] },
  { domain: 'wise.com', patterns: [/\bwise\b/, /\btransferwise\b/] },
  { domain: 'mercury.com', patterns: [/\bmercury\b/] },
  { domain: 'revolut.com', patterns: [/\brevolut\b/] },
  { domain: 'healthequity.com', patterns: [/\bhealth\s*equity\b/] },
  { domain: 'optumbank.com', patterns: [/\boptum\b/] },
  { domain: 'livelyme.com', patterns: [/\blively\b/] },
  { domain: 'rocketmortgage.com', patterns: [/\brocket\s*mortgage\b/, /\bquicken\s*loans\b/] },
  { domain: 'mrcooper.com', patterns: [/\bmr\.?\s*cooper\b/] },
  { domain: 'nelnet.com', patterns: [/\bnelnet\b/] },
  { domain: 'mohela.com', patterns: [/\bmohela\b/] },
  { domain: 'empower.com', patterns: [/\bempower\b/] },
  { domain: 'principal.com', patterns: [/\bprincipal\b/] },
  { domain: 'tiaa.org', patterns: [/\btiaa\b/] },
  { domain: 'transamerica.com', patterns: [/\btransamerica\b/] },
  { domain: 'firstcitizens.com', patterns: [/\bfirst\s*citizens\b/] },
  { domain: 'frostbank.com', patterns: [/\bfrost\s*bank\b/] },
];

const MERCHANT_RULES: BrandRule[] = [
  // Big Box & Online Retail
  { domain: 'target.com', patterns: [/\btarget\b/] },
  { domain: 'walmart.com', patterns: [/\bwal[-\s]*mart\b/, /\bwm\s*supercenter\b/] },
  { domain: 'costco.com', patterns: [/\bcostco\b/] },
  { domain: 'samsclub.com', patterns: [/\bsam'?s\s*club\b/] },
  { domain: 'bjs.com', patterns: [/\bbj'?s\s*wholesale\b/] },
  { domain: 'amazon.com', patterns: [/\bamazon\b/, /\bamzn\b/, /\bprime\s*video\b/] },
  { domain: 'bestbuy.com', patterns: [/\bbest\s*buy\b/] },
  { domain: 'homedepot.com', patterns: [/\bhome\s*depot\b/] },
  { domain: 'lowes.com', patterns: [/\blowe'?s\b/] },
  { domain: 'menards.com', patterns: [/\bmenards\b/] },
  { domain: 'acehardware.com', patterns: [/\bace\s*hardware\b/] },
  { domain: 'ikea.com', patterns: [/\bikea\b/] },
  { domain: 'wayfair.com', patterns: [/\bwayfair\b/] },
  { domain: 'etsy.com', patterns: [/\betsy\b/] },
  { domain: 'ebay.com', patterns: [/\bebay\b/] },
  { domain: 'kohls.com', patterns: [/\bkohl'?s\b/] },
  { domain: 'macys.com', patterns: [/\bmacy'?s\b/] },
  { domain: 'nordstrom.com', patterns: [/\bnordstrom\b/] },
  { domain: 'tjmaxx.com', patterns: [/\btj\s*maxx\b/, /\bt\.?j\.?\s*maxx\b/] },
  { domain: 'marshalls.com', patterns: [/\bmarshalls\b/] },
  { domain: 'homegoods.com', patterns: [/\bhomegoods\b/] },
  { domain: 'rossstores.com', patterns: [/\bross\s*(dress|stores)\b/] },
  { domain: 'dollar-general.com', patterns: [/\bdollar\s*general\b/] },
  { domain: 'dollartree.com', patterns: [/\bdollar\s*tree\b/] },
  { domain: 'fivebelow.com', patterns: [/\bfive\s*below\b/] },
  { domain: 'michaels.com', patterns: [/\bmichaels\b/] },
  { domain: 'hobbylobby.com', patterns: [/\bhobby\s*lobby\b/] },
  { domain: 'barnesandnoble.com', patterns: [/\bbarnes\s*(&|and)\s*noble\b/] },
  { domain: 'rei.com', patterns: [/\brei\b/] },
  { domain: 'dickssportinggoods.com', patterns: [/\bdick'?s\s*sporting\b/] },
  { domain: 'nike.com', patterns: [/\bnike\b/] },
  { domain: 'lululemon.com', patterns: [/\blululemon\b/] },
  { domain: 'patagonia.com', patterns: [/\bpatagonia\b/] },
  { domain: 'gap.com', patterns: [/\bold\s*navy\b/, /\bgap\b/, /\bbanana\s*republic\b/] },
  { domain: 'sephora.com', patterns: [/\bsephora\b/] },
  { domain: 'ulta.com', patterns: [/\bulta\b/] },
  { domain: 'chewy.com', patterns: [/\bchewy\b/] },
  { domain: 'petsmart.com', patterns: [/\bpetsmart\b/] },
  { domain: 'petco.com', patterns: [/\bpetco\b/] },

  // Groceries & Pharmacy
  { domain: 'wholefoodsmarket.com', patterns: [/\bwhole\s*foods\b/, /\bwfm\b/] },
  { domain: 'traderjoes.com', patterns: [/\btrader\s*joe'?s\b/] },
  { domain: 'kroger.com', patterns: [/\bkroger\b/, /\bfred\s*meyer\b/, /\bralphs\b/, /\bking\s*soopers\b/, /\bharris\s*teeter\b/] },
  { domain: 'publix.com', patterns: [/\bpublix\b/] },
  { domain: 'aldi.us', patterns: [/\baldi\b/] },
  { domain: 'lidl.com', patterns: [/\blidl\b/] },
  { domain: 'wegmans.com', patterns: [/\bwegmans\b/] },
  { domain: 'safeway.com', patterns: [/\bsafeway\b/] },
  { domain: 'albertsons.com', patterns: [/\balbertsons\b/] },
  { domain: 'meijer.com', patterns: [/\bmeijer\b/] },
  { domain: 'heb.com', patterns: [/\bh[-\s]?e[-\s]?b\b/] },
  { domain: 'sprouts.com', patterns: [/\bsprouts\b/] },
  { domain: 'hy-vee.com', patterns: [/\bhy[-\s]?vee\b/] },
  { domain: 'giantfood.com', patterns: [/\bgiant\s*food\b/] },
  { domain: 'stopandshop.com', patterns: [/\bstop\s*(&|and)\s*shop\b/] },
  { domain: 'foodlion.com', patterns: [/\bfood\s*lion\b/] },
  { domain: 'winndixie.com', patterns: [/\bwinn[-\s]?dixie\b/] },
  { domain: 'instacart.com', patterns: [/\binstacart\b/] },
  { domain: 'cvs.com', patterns: [/\bcvs\b/] },
  { domain: 'walgreens.com', patterns: [/\bwalgreens\b/] },
  { domain: 'riteaid.com', patterns: [/\brite\s*aid\b/] },

  // Coffee, Dining & Delivery
  { domain: 'starbucks.com', patterns: [/\bstarbucks\b/] },
  { domain: 'dunkindonuts.com', patterns: [/\bdunkin'?(\s*donuts)?\b/] },
  { domain: 'peets.com', patterns: [/\bpeet'?s\b/] },
  { domain: 'dutchbros.com', patterns: [/\bdutch\s*bros\b/] },
  { domain: 'mcdonalds.com', patterns: [/\bmcdonald'?s\b/] },
  { domain: 'chick-fil-a.com', patterns: [/\bchick[-\s]*fil[-\s]*a\b/] },
  { domain: 'chipotle.com', patterns: [/\bchipotle\b/] },
  { domain: 'panerabread.com', patterns: [/\bpanera\b/] },
  { domain: 'wendys.com', patterns: [/\bwendy'?s\b/] },
  { domain: 'bk.com', patterns: [/\bburger\s*king\b/] },
  { domain: 'tacobell.com', patterns: [/\btaco\s*bell\b/] },
  { domain: 'subway.com', patterns: [/\bsubway\b/] },
  { domain: 'dominos.com', patterns: [/\bdomino'?s\b/] },
  { domain: 'pizzahut.com', patterns: [/\bpizza\s*hut\b/] },
  { domain: 'papajohns.com', patterns: [/\bpapa\s*john'?s\b/] },
  { domain: 'sweetgreen.com', patterns: [/\bsweetgreen\b/] },
  { domain: 'cava.com', patterns: [/\bcava\b/] },
  { domain: 'shakeshack.com', patterns: [/\bshake\s*shack\b/] },
  { domain: 'fiveguys.com', patterns: [/\bfive\s*guys\b/] },
  { domain: 'in-n-out.com', patterns: [/\bin[-\s]*n[-\s]*out\b/] },
  { domain: 'culvers.com', patterns: [/\bculver'?s\b/] },
  { domain: 'raisingcanes.com', patterns: [/\braising\s*cane'?s\b/] },
  { domain: 'popeyes.com', patterns: [/\bpopeyes\b/] },
  { domain: 'kfc.com', patterns: [/\bkfc\b/] },
  { domain: 'jersey-mikes.com', patterns: [/\bjersey\s*mike'?s\b/] },
  { domain: 'jimmyjohns.com', patterns: [/\bjimmy\s*john'?s\b/] },
  { domain: 'pandaexpress.com', patterns: [/\bpanda\s*express\b/] },
  { domain: 'olivegarden.com', patterns: [/\bolive\s*garden\b/] },
  { domain: 'texasroadhouse.com', patterns: [/\btexas\s*roadhouse\b/] },
  { domain: 'doordash.com', patterns: [/\bdoordash\b/, /\bdd\s*\*?doordash\b/] },
  { domain: 'ubereats.com', patterns: [/\buber\s*eats\b/] },
  { domain: 'grubhub.com', patterns: [/\bgrubhub\b/] },

  // Gas, Auto & Transit
  { domain: 'shell.com', patterns: [/\bshell\b/] },
  { domain: 'chevron.com', patterns: [/\bchevron\b/] },
  { domain: 'exxon.com', patterns: [/\bexxon\b/, /\bmobil\b/] },
  { domain: 'bp.com', patterns: [/\bbp\b/] },
  { domain: 'sunoco.com', patterns: [/\bsunoco\b/] },
  { domain: 'speedway.com', patterns: [/\bspeedway\b/] },
  { domain: 'wawa.com', patterns: [/\bwawa\b/] },
  { domain: 'sheetz.com', patterns: [/\bsheetz\b/] },
  { domain: 'buc-ees.com', patterns: [/\bbuc[-\s]*ee'?s\b/] },
  { domain: 'circlek.com', patterns: [/\bcircle\s*k\b/] },
  { domain: '7-eleven.com', patterns: [/\b7[-\s]*eleven\b/] },
  { domain: 'quiktrip.com', patterns: [/\bquiktrip\b/, /\bqt\s+#?\d+\b/] },
  { domain: 'tesla.com', patterns: [/\btesla\b/] },
  { domain: 'autozone.com', patterns: [/\bautozone\b/] },
  { domain: 'oreillyauto.com', patterns: [/\bo'?reilly\b/] },
  { domain: 'jiffylube.com', patterns: [/\bjiffy\s*lube\b/] },
  { domain: 'valvoline.com', patterns: [/\bvalvoline\b/] },
  { domain: 'discounttire.com', patterns: [/\bdiscount\s*tire\b/] },
  { domain: 'uber.com', patterns: [/\buber\b/] },
  { domain: 'lyft.com', patterns: [/\blyft\b/] },

  // Tech, Streaming & Subscriptions
  { domain: 'apple.com', patterns: [/\bapple\b/, /\bicloud\b/, /\bapp\s*store\b/, /\bitunes\b/] },
  { domain: 'youtube.com', patterns: [/\byoutube\b/] },
  { domain: 'google.com', patterns: [/\bgoogle\b/] },
  { domain: 'microsoft.com', patterns: [/\bmicrosoft\b/, /\bmsft\b/] },
  { domain: 'netflix.com', patterns: [/\bnetflix\b/] },
  { domain: 'spotify.com', patterns: [/\bspotify\b/] },
  { domain: 'hulu.com', patterns: [/\bhulu\b/] },
  { domain: 'disneyplus.com', patterns: [/\bdisney\s*\+?\b/] },
  { domain: 'max.com', patterns: [/\bhbo\b/, /\bhbo\s*max\b/] },
  { domain: 'peacocktv.com', patterns: [/\bpeacock\b/] },
  { domain: 'paramountplus.com', patterns: [/\bparamount\b/] },
  { domain: 'audible.com', patterns: [/\baudible\b/] },
  { domain: 'nytimes.com', patterns: [/\bny\s*times\b/, /\bnew\s*york\s*times\b/] },
  { domain: 'wsj.com', patterns: [/\bwsj\b/, /\bwall\s*street\s*journal\b/] },
  { domain: 'openai.com', patterns: [/\bopenai\b/, /\bchatgpt\b/] },
  { domain: 'anthropic.com', patterns: [/\banthropic\b/, /\bclaude\b/] },
  { domain: 'github.com', patterns: [/\bgithub\b/] },
  { domain: 'dropbox.com', patterns: [/\bdropbox\b/] },
  { domain: '1password.com', patterns: [/\b1password\b/] },
  { domain: 'adobe.com', patterns: [/\badobe\b/] },
  { domain: 'steampowered.com', patterns: [/\bsteam\b/] },
  { domain: 'playstation.com', patterns: [/\bplaystation\b/, /\bpsn\b/] },
  { domain: 'nintendo.com', patterns: [/\bnintendo\b/] },
  { domain: 'xbox.com', patterns: [/\bxbox\b/] },

  // Telecom, Utilities & Insurance
  { domain: 'att.com', patterns: [/\bat&t\b/, /\batt\b/] },
  { domain: 'verizon.com', patterns: [/\bverizon\b/] },
  { domain: 't-mobile.com', patterns: [/\bt[-\s]*mobile\b/] },
  { domain: 'mintmobile.com', patterns: [/\bmint\s*mobile\b/] },
  { domain: 'visible.com', patterns: [/\bvisible\b/] },
  { domain: 'xfinity.com', patterns: [/\bxfinity\b/, /\bcomcast\b/] },
  { domain: 'spectrum.com', patterns: [/\bspectrum\b/] },
  { domain: 'cox.com', patterns: [/\bcox\b/] },
  { domain: 'starlink.com', patterns: [/\bstarlink\b/] },
  { domain: 'geico.com', patterns: [/\bgeico\b/] },
  { domain: 'progressive.com', patterns: [/\bprogressive\b/] },
  { domain: 'statefarm.com', patterns: [/\bstate\s*farm\b/] },
  { domain: 'allstate.com', patterns: [/\ballstate\b/] },
  { domain: 'libertymutual.com', patterns: [/\bliberty\s*mutual\b/] },
  { domain: 'lemonade.com', patterns: [/\blemonade\b/] },

  // Travel & Fitness
  { domain: 'airbnb.com', patterns: [/\bairbnb\b/] },
  { domain: 'vrbo.com', patterns: [/\bvrbo\b/] },
  { domain: 'delta.com', patterns: [/\bdelta\s*air\b/, /^delta$/] },
  { domain: 'united.com', patterns: [/\bunited\s*air\b/] },
  { domain: 'aa.com', patterns: [/\bamerican\s*air\b/] },
  { domain: 'southwest.com', patterns: [/\bsouthwest\s*air\b/, /^southwest$/] },
  { domain: 'jetblue.com', patterns: [/\bjetblue\b/] },
  { domain: 'marriott.com', patterns: [/\bmarriott\b/, /\bcourtyard\b/, /\bwestin\b/] },
  { domain: 'hilton.com', patterns: [/\bhilton\b/, /\bhampton\s*inn\b/] },
  { domain: 'hyatt.com', patterns: [/\bhyatt\b/] },
  { domain: 'planetfitness.com', patterns: [/\bplanet\s*fitness\b/] },
  { domain: 'onepeloton.com', patterns: [/\bpeloton\b/] },
  { domain: 'ymca.org', patterns: [/\bymca\b/] },
  { domain: 'orangetheory.com', patterns: [/\borangetheory\b/] },
  { domain: 'equinox.com', patterns: [/\bequinox\b/] },
  { domain: 'usps.com', patterns: [/\busps\b/] },
  { domain: 'ups.com', patterns: [/\bups\s*store\b/, /^ups$/] },
  { domain: 'fedex.com', patterns: [/\bfedex\b/] },
];

function cleanPayeeForMatching(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^(pos|debit|ach|chk\s*crd|checkcard|purchase|recurring|autopay)\s+/i, '')
    .replace(/^(tst|sq|sp|pp|paypal|dd|grubhub)\s*\*\s*/i, '')
    .replace(/\b(t-\d+|#\d+)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchBankDomain(name: string): string | null {
  const cleaned = name.trim().toLowerCase();
  if (!cleaned) return null;
  for (const rule of BANK_RULES) {
    if (rule.patterns.some((re) => re.test(cleaned))) {
      return rule.domain;
    }
  }
  return null;
}

export function matchMerchantDomain(name: string): string | null {
  const cleaned = cleanPayeeForMatching(name);
  if (!cleaned) return null;

  // If the payee itself looks like a bare domain (e.g. "Target.com" or "netflix.com")
  const bare = normalizeClientDomain(cleaned);
  if (bare && bare !== 'none') return bare;

  for (const rule of MERCHANT_RULES) {
    if (rule.patterns.some((re) => re.test(cleaned))) {
      return rule.domain;
    }
  }
  for (const rule of BANK_RULES) {
    if (rule.patterns.some((re) => re.test(cleaned))) {
      return rule.domain;
    }
  }
  return null;
}

export function resolveAccountLogoDomain(name: string, explicitDomain?: string | null): string | null {
  const normalized = normalizeClientDomain(explicitDomain);
  if (normalized === 'none') return null;
  if (normalized) return normalized;
  return matchBankDomain(name);
}

export function resolvePayeeLogoDomain(name: string, explicitDomain?: string | null): string | null {
  const normalized = normalizeClientDomain(explicitDomain);
  if (normalized === 'none') return null;
  if (normalized) return normalized;
  return matchMerchantDomain(name);
}
