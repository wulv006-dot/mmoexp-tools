/* =========================================================
 *  api.js — back-office data layer
 *
 *  The console is its own app: no shared code with web/ so the
 *  public bundle can never leak an admin screen. Everything here
 *  talks to the app's cloud database through the publishable key;
 *  the admin key is checked inside every RPC, so a copy of this
 *  file without the key opens nothing.
 * ========================================================= */
(function (global) {
  'use strict';



  /* competition id → ESPN feed path. The id is what the public site stores
     in match_votes.league (`eng.1` slugified), so the console must key on
     exactly that or league toggles and logos silently miss. */
  /* ESPN ships two cuts of every badge: the plain one for light surfaces and
     the "-dark" one for dark surfaces. Several of the dark cuts (Premier
     League, Ligue 1, Champions League) are pure white artwork, so they must
     always sit on the dark plate the stylesheet provides — rendering them on
     a white panel makes the badge invisible. The plain cut is kept for the
     rare badge that only ships in one flavour. */
  var ESPN = {
    "por-1": {"sport":"soccer","path":"por.1","name":"Primeira Liga","cn":"葡超","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/14.png"},
    "ned-1": {"sport":"soccer","path":"ned.1","name":"Eredivisie","cn":"荷甲","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/11.png"},
    "ksa-1": {"sport":"soccer","path":"ksa.1","name":"Saudi Pro League","cn":"沙特职业联赛","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2488.png"},
    "uefa-europa": {"sport":"soccer","path":"uefa.europa","name":"Europa League","cn":"欧联杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2310.png"},
    "uefa-europa-conf": {"sport":"soccer","path":"uefa.europa.conf","name":"Conference League","cn":"欧协联","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/20296.png"},
    "eng-fa": {"sport":"soccer","path":"eng.fa","name":"FA Cup","cn":"英格兰足总杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/40.png"},
    "esp-copa_del_rey": {"sport":"soccer","path":"esp.copa_del_rey","name":"Copa del Rey","cn":"西班牙国王杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/80.png"},
    "eng-league_cup": {"sport":"soccer","path":"eng.league_cup","name":"Carabao Cup","cn":"英格兰联赛杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/41.png"},
    "ger-dfb_pokal": {"sport":"soccer","path":"ger.dfb_pokal","name":"DFB-Pokal","cn":"德国杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2061.png"},
    "ita-coppa_italia": {"sport":"soccer","path":"ita.coppa_italia","name":"Coppa Italia","cn":"意大利杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500/2192.png"},
    "fra-coupe_de_france": {"sport":"soccer","path":"fra.coupe_de_france","name":"Coupe de France","cn":"法国杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/182.png"},
    "usa-1": {"sport":"soccer","path":"usa.1","name":"MLS","cn":"美职联 MLS","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/19.png"},
    "uefa-nations": {"sport":"soccer","path":"uefa.nations","name":"UEFA Nations League","cn":"欧国联","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2395.png"},
    "uefa-euro": {"sport":"soccer","path":"uefa.euro","name":"UEFA Euro","cn":"欧洲杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/74.png"},
    "conmebol-america": {"sport":"soccer","path":"conmebol.america","name":"Copa América","cn":"美洲杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/83.png"},
    "fifa-world": {"sport":"soccer","path":"fifa.world","name":"FIFA World Cup","cn":"世界杯","logo":"https://a.espncdn.com/i/leaguelogos/soccer/500-dark/4.png"},
    "esp-super_cup": {"sport":"soccer","path":"esp.super_cup","name":"Spanish Super Cup","cn":"西班牙超级杯","logo":"https://a.espncdn.com/guid/f3ea21b4-d55a-317d-9e8e-6dfd6cd7963a/logos/default-dark.png"},
    "eng-charity": {"sport":"soccer","path":"eng.charity","name":"FA Community Shield","cn":"英格兰社区盾杯","logo":"assets/competitions/eng-charity.png"},
    "ita-super_cup": {"sport":"soccer","path":"ita.super_cup","name":"Italian Super Cup","cn":"意大利超级杯","logo":"https://a.espncdn.com/guid/9ac93c94-9f6b-4428-839d-1b8a5fdc7a6a/logos/default-dark.png"},
    "ger-super_cup": {"sport":"soccer","path":"ger.super_cup","name":"German Super Cup","cn":"德国超级杯","logo":"assets/competitions/ger-super_cup.png"},
    "fra-super_cup": {"sport":"soccer","path":"fra.super_cup","name":"Trophée des Champions","cn":"法国超级杯","logo":"assets/competitions/fra-super_cup.png"},
    nba: { sport: 'basketball', path: 'nba', name: 'NBA', cn: 'NBA', logo: 'https://a.espncdn.com/i/teamlogos/leagues/500-dark/nba.png' },
    'eng-1': { sport: 'soccer', path: 'eng.1', name: 'Premier League', cn: '英超', logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/23.png' },
    'esp-1': { sport: 'soccer', path: 'esp.1', name: 'LaLiga', cn: '西甲', logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/15.png' },
    'ita-1': { sport: 'soccer', path: 'ita.1', name: 'Serie A', cn: '意甲', logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/12.png' },
    'ger-1': { sport: 'soccer', path: 'ger.1', name: 'Bundesliga', cn: '德甲', logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/10.png' },
    'fra-1': { sport: 'soccer', path: 'fra.1', name: 'Ligue 1', cn: '法甲', logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/9.png' },
    'uefa-champions': { sport: 'soccer', path: 'uefa.champions', name: 'Champions League', cn: '欧冠', logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2.png' },
    /* the American leagues that out-draw the NBA at home */
    nfl: { sport: 'football', path: 'nfl', name: 'NFL', cn: 'NFL', logo: 'https://a.espncdn.com/i/teamlogos/leagues/500-dark/nfl.png' },
    'college-football': { sport: 'football', path: 'college-football', name: 'NCAA Football', cn: 'NCAA 大学橄榄球', "logo":"assets/competitions/college-football.png" },
    mlb: { sport: 'baseball', path: 'mlb', name: 'MLB', cn: 'MLB', logo: 'https://a.espncdn.com/i/teamlogos/leagues/500-dark/mlb.png' }
  };
  /* older rows may still carry the short alias */
  var LEGACY = { epl: 'eng-1', laliga: 'esp-1', seriea: 'ita-1', bundesliga: 'ger-1', ligue1: 'fra-1', ucl: 'uefa-champions' };
  /* the public site lists them in this order; settings reuses it. */
  var LEAGUE_ORDER = ["eng-1","esp-1","ita-1","ger-1","fra-1","por-1","ned-1","usa-1","ksa-1","uefa-champions","uefa-europa","uefa-europa-conf","eng-fa","eng-league_cup","esp-copa_del_rey","ita-coppa_italia","ger-dfb_pokal","fra-coupe_de_france","eng-charity","esp-super_cup","ita-super_cup","ger-super_cup","fra-super_cup","fifa-world","uefa-euro","conmebol-america","uefa-nations","nba","nfl","college-football","mlb"];

  /* ESPN only ships English team labels, and an operator reading a Chinese
     console should not have to decode "Nottm Forest". Every key the feed is
     known to emit is listed (short display name, long display name and the
     common abbreviation all point at the same club); anything missing falls
     back to the feed's own text rather than inventing a translation. */
  var TEAM_CN = {
    /* ---- NBA ---- */
    'Hawks': '老鹰', 'Celtics': '凯尔特人', 'Nets': '篮网', 'Hornets': '黄蜂',
    'Bulls': '公牛', 'Cavaliers': '骑士', 'Cavs': '骑士', 'Mavericks': '独行侠',
    'Mavs': '独行侠', 'Nuggets': '掘金', 'Pistons': '活塞', 'Warriors': '勇士',
    'Rockets': '火箭', 'Pacers': '步行者', 'Clippers': '快船', 'Lakers': '湖人',
    'Grizzlies': '灰熊', 'Heat': '热火', 'Bucks': '雄鹿', 'Timberwolves': '森林狼',
    'Pelicans': '鹈鹕', 'Knicks': '尼克斯', 'Thunder': '雷霆', 'Magic': '魔术',
    '76ers': '76人', 'Sixers': '76人', 'Suns': '太阳', 'Trail Blazers': '开拓者',
    'Blazers': '开拓者', 'Kings': '国王', 'Spurs': '马刺', 'Raptors': '猛龙',
    'Jazz': '爵士', 'Wizards': '奇才',

    /* ---- Premier League ---- */
    'Arsenal': '阿森纳', 'Aston Villa': '阿斯顿维拉', 'Bournemouth': '伯恩茅斯',
    'Brentford': '布伦特福德', 'Brighton': '布莱顿', 'Brighton & Hove Albion': '布莱顿',
    'Burnley': '伯恩利', 'Chelsea': '切尔西', 'Crystal Palace': '水晶宫',
    'Everton': '埃弗顿', 'Fulham': '富勒姆', 'Leeds': '利兹联', 'Leeds United': '利兹联',
    'Liverpool': '利物浦', 'Man City': '曼城', 'Manchester City': '曼城',
    'Man United': '曼联', 'Manchester United': '曼联', 'Newcastle': '纽卡斯尔',
    'Newcastle United': '纽卡斯尔', 'Nottm Forest': '诺丁汉森林',
    'Nottingham Forest': '诺丁汉森林', 'Sunderland': '桑德兰',
    'Tottenham': '热刺', 'Tottenham Hotspur': '热刺', 'Spurs': '热刺',
    'West Ham': '西汉姆联', 'West Ham United': '西汉姆联',
    'Wolves': '狼队', 'Wolverhampton': '狼队', 'Wolverhampton Wanderers': '狼队',
    'Ipswich': '伊普斯维奇', 'Ipswich Town': '伊普斯维奇',
    'Leicester': '莱斯特城', 'Leicester City': '莱斯特城',
    'Southampton': '南安普顿', 'Sheffield United': '谢菲联',
    'Coventry': '考文垂', 'Coventry City': '考文垂', 'Hull': '赫尔城', 'Hull City': '赫尔城',
    'C Palace': '水晶宫',

    /* ---- LaLiga ---- */
    'Alavés': '阿拉维斯', 'Alaves': '阿拉维斯', 'Athletic Club': '毕尔巴鄂竞技',
    'Athletic Bilbao': '毕尔巴鄂竞技', 'Atlético Madrid': '马德里竞技',
    'Atlético': '马德里竞技', 'Atleti': '马德里竞技', 'Barcelona': '巴塞罗那',
    'Barça': '巴塞罗那', 'Celta Vigo': '塞尔塔', 'Celta': '塞尔塔', 'Elche': '埃尔切',
    'Espanyol': '西班牙人', 'Getafe': '赫塔费', 'Girona': '赫罗纳', 'Levante': '莱万特',
    'Mallorca': '马略卡', 'Osasuna': '奥萨苏纳', 'Rayo Vallecano': '巴列卡诺',
    'Real Betis': '贝蒂斯', 'Betis': '贝蒂斯', 'Real Madrid': '皇家马德里',
    'Real Oviedo': '奥维耶多', 'Real Sociedad': '皇家社会', 'Sociedad': '皇家社会',
    'Sevilla': '塞维利亚', 'Valencia': '瓦伦西亚', 'Villarreal': '比利亚雷亚尔',
    'Málaga': '马拉加', 'Malaga': '马拉加', 'Las Palmas': '拉斯帕尔马斯',
    'Valladolid': '巴拉多利德', 'Leganés': '莱加内斯', 'Almería': '阿尔梅里亚',
    'Deportivo': '拉科鲁尼亚', 'Deportivo La Coruña': '拉科鲁尼亚',
    'Racing': '桑坦德竞技', 'Racing Santander': '桑坦德竞技',
    'Rayo': '巴列卡诺',

    /* ---- Serie A ---- */
    'Atalanta': '亚特兰大', 'Bologna': '博洛尼亚', 'Cagliari': '卡利亚里',
    'Como': '科莫', 'Cremonese': '克雷莫纳', 'Fiorentina': '佛罗伦萨',
    'Genoa': '热那亚', 'Verona': '维罗纳', 'Hellas Verona': '维罗纳',
    'Inter': '国际米兰', 'Inter Milan': '国际米兰', 'Juventus': '尤文图斯',
    'Juve': '尤文图斯', 'Lazio': '拉齐奥', 'Lecce': '莱切', 'Milan': 'AC米兰',
    'AC Milan': 'AC米兰', 'Napoli': '那不勒斯', 'Parma': '帕尔马', 'Pisa': '比萨',
    'Roma': '罗马', 'Sassuolo': '萨索洛', 'Torino': '都灵', 'Udinese': '乌迪内斯',
    'Empoli': '恩波利', 'Monza': '蒙扎', 'Venezia': '威尼斯',
    'AS Roma': '罗马', 'Frosinone': '弗罗西诺内',

    /* ---- Bundesliga ---- */
    'Augsburg': '奥格斯堡', 'Union Berlin': '柏林联合', 'Werder Bremen': '云达不莱梅',
    'Bremen': '云达不莱梅', 'Dortmund': '多特蒙德', 'B. Dortmund': '多特蒙德',
    'Borussia Dortmund': '多特蒙德', 'E. Frankfurt': '法兰克福',
    'Eintracht Frankfurt': '法兰克福', 'Frankfurt': '法兰克福', 'Freiburg': '弗赖堡',
    'Hamburg': '汉堡', 'Hamburger SV': '汉堡', 'Heidenheim': '海登海姆',
    'Hoffenheim': '霍芬海姆', 'Köln': '科隆', 'FC Köln': '科隆',
    'RB Leipzig': '莱比锡', 'Leipzig': '莱比锡', 'Leverkusen': '勒沃库森',
    'B. Leverkusen': '勒沃库森', 'Bayer Leverkusen': '勒沃库森', 'Mainz': '美因茨',
    'Gladbach': '门兴', 'B. Mönchengladbach': '门兴', 'Mönchengladbach': '门兴',
    'Bayern': '拜仁慕尼黑', 'Bayern Munich': '拜仁慕尼黑', 'St. Pauli': '圣保利',
    'Stuttgart': '斯图加特', 'Wolfsburg': '沃尔夫斯堡', 'Bochum': '波鸿',
    'Holstein Kiel': '荷尔斯泰因基尔',
    'Cologne': '科隆', 'FC Cologne': '科隆', 'Paderborn': '帕德博恩',
    'SC Paderborn 07': '帕德博恩', 'Elversberg': '埃尔弗斯贝格',
    'SV Elversberg': '埃尔弗斯贝格', 'Schalke': '沙尔克04', 'Schalke 04': '沙尔克04',

    /* ---- Ligue 1 ---- */
    'Angers': '昂热', 'Auxerre': '欧塞尔', 'Brest': '布雷斯特', 'Le Havre': '勒阿弗尔',
    'Lens': '朗斯', 'Lille': '里尔', 'Lorient': '洛里昂', 'Lyon': '里昂',
    'Marseille': '马赛', 'Metz': '梅斯', 'Monaco': '摩纳哥', 'Nantes': '南特',
    'Nice': '尼斯', 'PSG': '巴黎圣日耳曼', 'Paris SG': '巴黎圣日耳曼',
    'Paris Saint-Germain': '巴黎圣日耳曼', 'Paris FC': '巴黎FC',
    'Strasbourg': '斯特拉斯堡', 'R. Strasbourg': '斯特拉斯堡', 'Rennes': '雷恩',
    'Toulouse': '图卢兹', 'Reims': '兰斯', 'Saint-Étienne': '圣埃蒂安',
    'Le Havre AC': '勒阿弗尔', 'Le Mans': '勒芒', 'Troyes': '特鲁瓦',

    /* ---- UEFA (clubs the five leagues above do not cover) ---- */
    'Galatasaray': '加拉塔萨雷', 'Fenerbahçe': '费内巴切', 'Fenerbahce': '费内巴切',
    'Beşiktaş': '贝西克塔斯', 'Besiktas': '贝西克塔斯', 'Trabzonspor': '特拉布宗',
    'Athletic': '毕尔巴鄂竞技', 'Real Betis': '贝蒂斯',
    'Club Brugge': '布鲁日', 'Club Brugge KV': '布鲁日', 'Brugge': '布鲁日',
    'Union SG': '圣吉尔联', 'Union Saint-Gilloise': '圣吉尔联',
    'Anderlecht': '安德莱赫特', 'Genk': '亨克',
    'Feyenoord': '费耶诺德', 'Ajax': '阿贾克斯', 'PSV': '埃因霍温',
    'PSV Eindhoven': '埃因霍温', 'AZ Alkmaar': '阿尔克马尔', 'AZ': '阿尔克马尔',
    'Twente': '特温特', 'Utrecht': '乌得勒支',
    'Shakhtar': '顿涅茨克矿工', 'Shakhtar Donetsk': '顿涅茨克矿工',
    'Dynamo Kyiv': '基辅迪纳摩', 'Dnipro': '第聂伯罗',
    'Sporting': '葡萄牙体育', 'Sporting CP': '葡萄牙体育', 'Sporting Lisbon': '葡萄牙体育',
    'Benfica': '本菲卡', 'Porto': '波尔图', 'Braga': '布拉加',
    'FC Porto': '波尔图', 'Sabah': '沙巴', 'Sabah FK': '沙巴',
    'LASK': '林茨', 'LASK Linz': '林茨', 'Salzburg': '萨尔茨堡',
    'RB Salzburg': '萨尔茨堡', 'Sturm Graz': '格拉茨风暴', 'Rapid Vienna': '维也纳快速',
    'Viking': '维京', 'Viking FK': '维京', 'Bodø/Glimt': '博多格林特',
    'Bodo/Glimt': '博多格林特', 'Molde': '莫尔德', 'Rosenborg': '罗森博格',
    'Celtic': '凯尔特人', 'Rangers': '格拉斯哥流浪者', 'Aberdeen': '阿伯丁',
    'Copenhagen': '哥本哈根', 'FC Copenhagen': '哥本哈根', 'Midtjylland': '中日德兰',
    'Slavia Prague': '布拉格斯拉维亚', 'Sparta Prague': '布拉格斯巴达',
    'Viktoria Plzeň': '比尔森胜利', 'Viktoria Plzen': '比尔森胜利',
    'Dinamo Zagreb': '萨格勒布迪纳摩', 'Red Star Belgrade': '贝尔格莱德红星',
    'Crvena Zvezda': '贝尔格莱德红星', 'Partizan': '贝尔格莱德游击队',
    'Olympiacos': '奥林匹亚科斯', 'Panathinaikos': '帕纳辛奈科斯',
    'AEK Athens': '雅典AEK', 'PAOK': '塞萨洛尼基',
    'Young Boys': '伯尔尼年轻人', 'Basel': '巴塞尔', 'Zürich': '苏黎世',
    'Qarabag': '卡拉巴赫', 'Qarabağ': '卡拉巴赫', 'Pafos': '帕福斯',
    'Kairat': '阿拉木图卡拉特', 'Kairat Almaty': '阿拉木图卡拉特',
    'Astana': '阿斯塔纳', 'Hapoel': '夏普尔', 'Maccabi Tel Aviv': '特拉维夫马卡比',
    'Ferencváros': '费伦茨瓦罗斯', 'Ferencvaros': '费伦茨瓦罗斯',
    'Legia Warsaw': '华沙莱吉亚', 'Lech Poznań': '波兹南莱赫',
    'Ludogorets': '卢多戈雷茨', 'Sheriff': '谢里夫', 'Malmo': '马尔默',
    'Malmö': '马尔默', 'Häcken': '赫根', 'Rijeka': '里耶卡',
    'Shamrock Rovers': '沙姆洛克流浪', 'Lincoln Red Imps': '林肯红魔',
    'The New Saints': '新圣徒', 'Drita': '德里塔',
    'S Bratislava': '斯洛万布拉迪斯拉发', 'Slovan Bratislava': '斯洛万布拉迪斯拉发',

    /* ---- NFL ---- */
    'Cardinals': '红雀', 'Falcons': '猎鹰', 'Ravens': '乌鸦', 'Bills': '比尔',
    'Panthers': '黑豹', 'Bears': '熊', 'Bengals': '孟加拉虎', 'Browns': '布朗',
    'Cowboys': '牛仔', 'Broncos': '野马', 'Lions': '雄狮', 'Packers': '包装工',
    'Texans': '德州人', 'Colts': '小马', 'Jaguars': '美洲虎', 'Chiefs': '酋长',
    'Raiders': '突袭者', 'Chargers': '闪电', 'Rams': '公羊', 'Dolphins': '海豚',
    'Vikings': '维京人', 'Patriots': '爱国者', 'Saints': '圣徒', 'Giants': '巨人',
    'Jets': '喷气机', 'Eagles': '老鹰', 'Steelers': '钢人', '49ers': '49人',
    'Seahawks': '海鹰', 'Buccaneers': '海盗', 'Titans': '泰坦', 'Commanders': '指挥官',

    /* ---- MLB ----
       "Rangers" is deliberately absent: the same key already means Glasgow
       Rangers in the football map, and a Champions League card showing
       "游骑兵" would be worse than leaving the MLB one in English */
    'Diamondbacks': '响尾蛇', 'Braves': '勇士', 'Orioles': '金莺', 'Red Sox': '红袜',
    'Cubs': '小熊', 'White Sox': '白袜', 'Reds': '红人', 'Guardians': '守护者',
    'Rockies': '落基山', 'Tigers': '老虎', 'Astros': '太空人', 'Royals': '皇家',
    'Angels': '天使', 'Dodgers': '道奇', 'Marlins': '马林鱼', 'Brewers': '酿酒人',
    'Twins': '双城', 'Mets': '大都会', 'Yankees': '洋基', 'Athletics': '运动家',
    'Phillies': '费城人', 'Pirates': '海盗', 'Padres': '教士', 'Mariners': '水手',
    'Rays': '光芒', 'Blue Jays': '蓝鸟', 'Nationals': '国民',

  };

  var Api = {
    ESPN: ESPN,
    LEAGUE_ORDER: LEAGUE_ORDER,
    /** resolve a stored league value (id or legacy alias) to feed metadata */
    meta: function (id) { return ESPN[LEGACY[id] || id] || null; },
    /** Chinese label for a team the feed reported, English fallback */
    cnTeam: function (name) {
      var s = String(name == null ? '' : name).trim();
      if (!s) return '';
      return TEAM_CN[s] || TEAM_CN[s.replace(/^LA\s+/i, '')] || s;
    },
    session: null,
    rpc(fn,args){return AdminAuth.request('rpc/'+fn,args||{});},
    localServer(){return true;},
    /* ---------- read ---------- */
    overview: function () { return this.rpc('admin_overview'); },
    trend: function (days) { return this.rpc('admin_trend', { p_days: days || 14 }); },
    leagueReport: function (days) { return this.rpc('admin_league_report', { p_days: days || 30 }); },
    queue: function (days) { return this.rpc('admin_settlement_queue', { p_days: days || 30 }); },
    report: function (days) { return this.rpc('admin_vote_report', { p_days: days || 7 }); },
    ballots: function (matchId, limit) { return this.rpc('admin_list_ballots', { p_match_id: matchId || null, p_limit: limit || 300 }); },
    bans: function () { return this.rpc('admin_list_bans'); },
    audit: function (limit) { return this.rpc('admin_audit_list', { p_limit: limit || 120 }); },
    topVoters: function (limit) { return this.rpc('admin_top_voters', { p_limit: limit || 30 }); },
    config: function () { return this.rpc('admin_get_config'); },

    /* ---------- write ---------- */
    /* no upset weighting any more — every correct pick is worth the base score.
       p_upset is still sent as false so an older deploy of the function (whose
       default is true) can never re-apply the multiplier. */
    settle: function (matchId, home, away, base) {
      return this.rpc('admin_settle_match', {
        p_match_id: matchId, p_home: home, p_away: away, p_base: base, p_upset: false
      });
    },
    unsettle: function (matchId) { return this.rpc('admin_unsettle_match', { p_match_id: matchId }); },
    clearMatch: function (matchId) { return this.rpc('admin_clear_match', { p_match_id: matchId }); },
    clearAllVotes: function () { return this.rpc('admin_clear_all_votes', {}); },
    deleteBallot: function (id) { return this.rpc('admin_delete_ballot', { p_id: id }); },
    banVoter: function (voterId, reason) { return this.rpc('admin_ban_voter', { p_voter_id: voterId, p_reason: reason || null }); },
    unbanVoter: function (voterId) { return this.rpc('admin_unban_voter', { p_voter_id: voterId }); },
    codeStatus: function (code, status) { return this.rpc('admin_set_code_status', { p_code: code, p_status: status }); },
    deleteDiscountCode: function (code) { return this.rpc('admin_delete_discount_code', { p_code: code }); },
    clearAllCodes: function () { return this.rpc('admin_clear_all_codes', {}); },
    saveConfig: function (data) { return this.rpc('admin_save_config', { p_data: data }); },

    /* ---------- accounts + discount codes ---------- */
    users: function (search) { return this.rpc('admin_list_users', { p_search: search || '', p_limit: 300 }); },
    banUser: function (userId, reason, banned) {
      return this.rpc('admin_ban_user', { p_user_id: userId, p_reason: reason || null, p_banned: banned !== false });
    },
    codeRules: function () { return this.rpc('admin_get_code_rules', {}); },
    /* two templates, one per sport: football carries the score, basketball
       only names the winner. The server picks by league (is_hoops). */
    saveCodeRules: function (pct, templateSoccer, days, sendEmail, templateHoops) {
      return this.rpc('admin_save_code_rules', {
        p_default_pct: pct,
        p_template_soccer: templateSoccer == null ? null : templateSoccer,
        p_expires_days: days,
        p_send_email: sendEmail,
        p_template_hoops: templateHoops == null ? null : templateHoops
      });
    },
    settleIssue: function (matchId, home, away, pct, homeName, awayName, code) {
      return this.rpc('admin_settle_issue', {
        p_match_id: matchId, p_home: home, p_away: away, p_pct: pct == null ? null : pct,
        p_home_name: homeName || null, p_away_name: awayName || null,
        p_code: code || null
      });
    },
    discountCodes: function (status) {
      return this.rpc('admin_list_discount_codes', { p_status: status || '', p_limit: 500 });
    },
    /* per-match edits: the code text itself, its %, its expiry */
    updateDiscountCode: function (code, next) {
      return this.rpc('admin_update_discount_code', {
        p_code: code,
        p_new_code: (next.code || '').trim() || null,
        p_pct: next.pct == null || next.pct === '' ? null : Number(next.pct),
        p_expires_at: next.expiresAt || null
      });
    },
    /* rewrite one code from the template — the final score decides who the
       {team} slot names, so it has to travel with the call */
    regenDiscountCode: function (code, template, ctx) {
      var c = ctx || {};
      return this.rpc('admin_regenerate_code', {
        p_code: code,
        p_template: (template || '').trim() || null,
        p_home_name: c.home || null,
        p_away_name: c.away || null,
        p_home_score: c.h == null ? null : Number(c.h),
        p_away_score: c.a == null ? null : Number(c.a),
        p_kickoff: c.kickoff || null,
        p_league: c.league || null
      });
    },
    /* one code for one fixture: leave code/expiry empty and the saved
       template + rules fill them in, or type both by hand. The two club
       names come from the feed so the stored label is readable even when
       the older vote rows never captured them. The score comes along too:
       a fixture nobody voted on has no vote rows at all, so the server
       cannot work out the winner on its own — without it the code would
       name the losing side. */
    issueCodeForMatch: function (matchId, pct, code, expiresAt, homeName, awayName, ctx) {
      var c = ctx || {};
      return this.rpc('admin_issue_code_for_match', {
        p_match_id: matchId,
        p_pct: pct == null || pct === '' ? null : Number(pct),
        p_code: (code || '').trim() || null,
        p_expires_at: expiresAt || null,
        p_home_name: homeName || null,
        p_away_name: awayName || null,
        p_home_score: c.h == null ? null : Number(c.h),
        p_away_score: c.a == null ? null : Number(c.a),
        p_kickoff: c.kickoff || null,
        p_league: c.league || null
      });
    },
    pendingEmails: function () { return this.rpc('admin_pending_emails', { p_limit: 100 }); },
    /* one code per match now, so a delivery is addressed by code + email */
    markEmailed: function (code, email, ok, error) {
      return this.rpc('admin_mark_code_emailed', {
        p_code: code, p_email: email, p_ok: !!ok, p_error: error || null
      });
    },
    claimStatus: function (code, email, status) {
      return this.rpc('admin_set_claim_status', { p_code: code, p_email: email, p_status: status });
    },

    me(){return AdminAuth.verify();},
    admins(){return AdminAuth.request('arena/admin/accounts-admin',{}).then(d=>d.accounts);},
    saveAdmin(body){return AdminAuth.request('arena/admin/accounts-admin',{...body,operation:'save'});},
    /* ---------- ESPN score lookup ----------
       Settlement needs the final score, and the feed serves it per
       competition. Reading it day by day costs two requests a day (the feed
       buckets games by its own US date, so a late tip-off sits on the day
       before), which made a one-week, seven-league view ~98 requests.
       ESPN accepts a whole month (`dates=202610`) and answers it in one
       call, so the month view costs seven requests in total. Everything
       below reads through that month cache. */
    _monthCache: {},
    /* when each month was fetched. Without it a cached month lived for the
       whole page session: a game that kicked off while the console was open
       kept showing its opening score, and because the settle button only
       appears once the feed says "post" it never showed up at all. The
       running month moves, so it expires fast; finished months are final
       and only need a slow recheck in case a fixture got moved. */
    _monthAt: {},
    _scoreTTLtoday: 20e3,
    _scoreTTLother: 600e3,
    _proxyOk: null,
    _forceFresh: false,

    monthKey: function (d) {
      var x = (d instanceof Date) ? d : new Date(d);
      var p = function (n) { return String(n).padStart(2, '0'); };
      return '' + x.getFullYear() + p(x.getMonth() + 1);
    },

    /** forget the cached month(s) around one local day; no argument = all */
    purgeScores: function (dayKey) {
      var self = this;
      if (!dayKey) {
        this._monthCache = {}; this._monthAt = {};
        /* also bust the server-side upstream cache on the next read, so the
           operator's "重新获取" / 刷新 really re-reads ESPN instead of being
           served the proxy's copy. One-shot: the flag clears on first use. */
        this._forceFresh = true;
        return;
      }
      var d = new Date(+dayKey.slice(0, 4), +dayKey.slice(4, 6) - 1, +dayKey.slice(6, 8));
      var months = [0, -1, 1].map(function (off) {
        return self.monthKey(new Date(d.getFullYear(), d.getMonth() + off, 1));
      });
      Object.keys(this._monthCache).forEach(function (ck) {
        if (months.indexOf(String(ck).split('|')[1]) >= 0) {
          delete self._monthCache[ck];
          delete self._monthAt[ck];
        }
      });
    },

    /** ESPN sits behind Akamai: a plain browser GET usually works, but when
        it doesn't the local serve.js proxy is the way out. Try direct, then
        the proxy, then give up and let the operator type the score. */
    espnGet: function (url) {
      var self = this;
      var viaProxy = function () {
        /* "重新获取赛果" sets `_forceFresh` for one pass so the server-side
           upstream cache (whose key strips `_nc`) is busted and ESPN is read
           again. Normal renders keep `_nc` off so the proxy cache still
           shields the throttled edge. */
        var u = url;
        if (self._forceFresh) {
          self._forceFresh = false;
          u = url + (url.indexOf('?') >= 0 ? '&' : '?') + '_nc=' + Date.now();
        }
        return fetch(window.__MC_BASE+'/api/espn?u=' + encodeURIComponent(u), { cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw new Error('proxy_' + r.status); return r.json(); });
      };
      var viaDirect = function () {
        return fetch(url, { cache: 'no-store' }).then(function (r) {
          if (!r.ok) throw new Error('http_' + r.status);
          return r.json();
        });
      };
      /* on the local preview server the proxy is right there and always wins */
      var local = /^https?:$/.test(location.protocol);
      if (local) return viaProxy().catch(viaDirect);
      return viaDirect().catch(function (e) {
        var probe = self._proxyOk === null
          ? fetch(window.__MC_BASE+'/health', { cache: 'no-store' }).then(function (r) { return r.ok; }).catch(function () { return false; })
          : Promise.resolve(self._proxyOk);
        return probe.then(function (ok) {
          self._proxyOk = ok;
          if (!ok) throw e;
          return viaProxy();
        });
      });
    },
    dayKey: function (iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return null;
      var p = function (n) { return String(n).padStart(2, '0'); };
      return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
    },
    scoresFor: function (league, dayKey) {
      var self = this;
      var d = new Date(+dayKey.slice(0, 4), +dayKey.slice(4, 6) - 1, +dayKey.slice(6, 8));
      var months = [this.monthKey(d)];
      /* the first days of a month can still hold a fixture the feed filed
         under the previous month, because it buckets by its own US date */
      if (+dayKey.slice(6, 8) <= 2) {
        months.push(this.monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)));
      }
      return Promise.all(months.map(function (ym) { return self.monthEvents(league, ym); }))
        .then(function (maps) {
          var out = {};
          maps.forEach(function (m) {
            Object.keys(m).forEach(function (id) {
              if (self.dayKey(m[id].date) === dayKey) out[id] = m[id];
            });
          });
          return out;
        });
    },

    /** one ESPN event → the row shape every view below expects */
    normEvent: function (ev) {
      var comp = (ev.competitions || [])[0] || {};
      var cs = comp.competitors || [];
      var home = cs.filter(function (c) { return c.homeAway === 'home'; })[0] || cs[0] || {};
      var away = cs.filter(function (c) { return c.homeAway === 'away'; })[0] || cs[1] || {};
      var st = (comp.status && comp.status.type) || {};
      return {
        id: String(ev.id),
        name: ev.name || '',
        short: ev.shortName || '',
        date: ev.date,
        state: st.state || 'pre',
        detail: st.shortDetail || st.detail || '',
        home: {
          name: (home.team && (home.team.shortDisplayName || home.team.displayName)) || 'Home',
          ab: (home.team && home.team.abbreviation) || 'H',
          logo: (home.team && home.team.logo) || '',
          score: home.score == null ? null : Number(home.score)
        },
        away: {
          name: (away.team && (away.team.shortDisplayName || away.team.displayName)) || 'Away',
          ab: (away.team && away.team.abbreviation) || 'A',
          logo: (away.team && away.team.logo) || '',
          score: away.score == null ? null : Number(away.score)
        }
      };
    },

    /** every fixture one competition lists for one calendar month */
    monthEvents: function (league, ym) {
      var self = this;
      var ck = league + '|' + ym;
      var ttl = ym === this.monthKey(new Date()) ? this._scoreTTLtoday : this._scoreTTLother;
      if (this._monthCache[ck] && Date.now() - (this._monthAt[ck] || 0) < ttl) {
        return Promise.resolve(this._monthCache[ck]);
      }
      var meta = this.meta(league) || ESPN.nba;
      /* ESPN serves this payload from two hosts. site.api.espn.com answers
         the local proxy but refuses a cross-origin browser call outright, so
         from the hosted console every request to it dies — which is why the
         table used to show no score at all online. site.web.api is the same
         feed, is the less throttled mirror, and does allow CORS; the public
         site has been reading it that way all along. Try that one first and
         keep the other as a fallback for network oddities. */
      var hosts = [
        'https://site.web.api.espn.com/apis/site/v2/sports/',
        'https://site.api.espn.com/apis/site/v2/sports/'
      ];
      var tail = meta.sport + '/' + meta.path + '/scoreboard?limit=200&dates=' + ym;
      var attempt = function (i) {
        if (i >= hosts.length) return Promise.reject(new Error('espn_unreachable'));
        return self.espnGet(hosts[i] + tail).catch(function () { return attempt(i + 1); });
      };
      return attempt(0).then(function (j) {
        var map = {};
        (j.events || []).forEach(function (ev) { var f = self.normEvent(ev); map[f.id] = f; });
        /* a rate-limited or dropped read comes back empty. Blanking a table
           that was fine twenty seconds ago is worse than showing a score
           that is slightly behind, so keep the last good snapshot. */
        if (!Object.keys(map).length && self._monthCache[ck] &&
            Object.keys(self._monthCache[ck]).length) {
          self._monthAt[ck] = Date.now();
          return self._monthCache[ck];
        }
        self._monthCache[ck] = map;
        self._monthAt[ck] = Date.now();
        return map;
      }).catch(function () { return self._monthCache[ck] || {}; });
    },

    /* ---------- every fixture between two days ----------
       The queue only knows matches somebody voted on, but the console
       should list the whole card like the public site does. ESPN rejects a
       date *range* (400) yet happily answers a whole month, so walk the
       months the window touches — one request per competition per month,
       no matter whether the window is a day, a week or a month. */
    fixturesRange: function (leagues, fromKey, toKey) {
      var self = this;
      /* an empty array means "no competition picked" — it must stay empty
         rather than quietly falling back to everything */
      var ids = Array.isArray(leagues) ? leagues : LEAGUE_ORDER;
      var parse = function (k) { return new Date(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8)); };
      var a = parse(fromKey), b = parse(toKey);

      var months = {};
      months[this.monthKey(new Date(a.getFullYear(), a.getMonth(), 1))] = true;
      var cur = new Date(a.getFullYear(), a.getMonth(), 1);
      while (cur <= b) {
        months[self.monthKey(cur)] = true;
        cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      }
      var mks = Object.keys(months);

      var found = [], jobs = [];
      ids.forEach(function (lg) {
        mks.forEach(function (ym) {
          jobs.push(self.monthEvents(lg, ym).then(function (map) {
            Object.keys(map).forEach(function (id) {
              var f = map[id];
              var dk = self.dayKey(f.date);
              if (dk && dk >= fromKey && dk <= toKey) {
                found.push({
                  id: id, league: lg, kickoff: f.date, state: f.state, detail: f.detail,
                  home: f.home, away: f.away
                });
              }
            });
          }));
        });
      });
      return Promise.all(jobs).then(function () {
        var seen = {}, list = [];
        found.forEach(function (f) {
          if (seen[f.id]) return;
          seen[f.id] = 1;
          list.push(f);
        });
        return list.sort(function (a, b) { return new Date(a.kickoff) - new Date(b.kickoff); });
      });
    },

    /** enrich settlement-queue rows with names + final scores */
    enrichQueue: function (rows) {
      var self = this;
      var needs = {}, keys = [];
      rows.forEach(function (r) {
        var dk = self.dayKey(r.kickoff);
        if (!dk) return;
        var k = r.league + '|' + dk;
        if (!needs[k]) { needs[k] = { league: r.league, dk: dk }; keys.push(k); }
      });
      return Promise.all(keys.map(function (k) {
        return self.scoresFor(needs[k].league, needs[k].dk).catch(function () { return {}; });
      })).then(function (maps) {
        var byKey = {};
        keys.forEach(function (k, i) { byKey[k] = maps[i] || {}; });
        return rows.map(function (r) {
          var dk = self.dayKey(r.kickoff);
          var map = (dk && byKey[r.league + '|' + dk]) || {};
          return Object.assign({}, r, { feed: map[String(r.match_id)] || null });
        });
      });
    }
  };

  global.Api = Api;
})(window);
