import { fetchApi, fetchViaWebview } from '@libs/fetch';
import { Filters, FilterTypes } from '@libs/filterInputs';
import { NovelStatus } from '@libs/novelStatus';
import {
  assertNoChallenge,
  checkResponse,
  createPluginError,
  PluginError,
} from '@libs/pluginError';
import { Plugin } from '@/types/plugin';
import { CheerioAPI, load as parseHTML } from 'cheerio';

/**
 * fanfiction.net, read from its mobile site. Phones asking for the desktop site
 * can be sent to the mobile one, and the app's hidden WebView does not follow a
 * page to another address: it waits until it times out.
 *
 * Cloudflare refuses plain requests, so that WebView (`fetchViaWebview`) reads
 * every page. A check that needs the person is reported as `Captcha`, for them
 * to pass in the visible WebView; the plugin never tries to.
 *
 * Paths: `s/<id>` for a story and `s/<id>/<n>` for a chapter. The site adds a
 * title slug to its links, which changes when a story is renamed, so it is
 * left out. A story has no page of its own: chapter 1 carries its details. The
 * mobile site numbers chapters without naming them, and shows the summary only
 * in lists.
 */
const WEBVIEW_TIMEOUT_MS = 30000;
/** Opening a story asks for the same page as its first chapter. */
const RECENT_PAGE_MS = 2 * 60 * 1000;
const RECENT_PAGES = 4;
const PAGE_READY = '#content';

/** The site's own numbers for its genres and languages. */
const GENRES: Record<string, string> = {
  Adventure: '6',
  Angst: '10',
  Crime: '18',
  Drama: '4',
  Family: '19',
  Fantasy: '14',
  Friendship: '21',
  General: '1',
  Horror: '8',
  Humor: '3',
  'Hurt/Comfort': '20',
  Mystery: '7',
  Parody: '9',
  Poetry: '5',
  Romance: '2',
  'Sci-Fi': '13',
  Spiritual: '15',
  Supernatural: '11',
  Suspense: '12',
  Tragedy: '16',
  Western: '17',
};
const LANGUAGES: Record<string, string> = {
  English: '1',
  Spanish: '2',
  Portuguese: '8',
  French: '3',
  German: '4',
  Italian: '11',
  Indonesian: '32',
  Russian: '10',
  Chinese: '5',
  Japanese: '6',
  Korean: '36',
  Vietnamese: '37',
  Filipino: '21',
  Polish: '13',
  Dutch: '7',
  Turkish: '30',
  Afrikaans: '45',
  Albanian: '28',
  Arabic: '16',
  Bulgarian: '12',
  Catalan: '34',
  Croatian: '33',
  Czech: '31',
  Danish: '19',
  Devanagari: '39',
  Esperanto: '22',
  Estonian: '41',
  Farsi: '25',
  Finnish: '20',
  Greek: '26',
  Hebrew: '15',
  Hindi: '23',
  Hungarian: '14',
  Icelandic: '40',
  Latin: '35',
  Malay: '42',
  Norwegian: '18',
  Romanian: '27',
  Serbian: '29',
  Slovak: '43',
  Swedish: '17',
  Thai: '38',
  Ukrainian: '44',
};

/**
 * Stories by length. A fandom takes `len` and a title search `words`; where the
 * site has no such choice, the nearest wider one is asked for and the rest is
 * left out here.
 */
const LENGTHS: Record<
  string,
  {
    label: string;
    len: string;
    words: string;
    partly?: boolean;
    min?: number;
    max?: number;
  }
> = {
  u1: { label: 'Under 1K words', len: '11', words: '1', max: 1000 },
  u5: { label: 'Under 5K words', len: '51', words: '2', max: 5000 },
  o1: { label: 'Over 1K words', len: '1', words: '', min: 1000 },
  o5: { label: 'Over 5K words', len: '5', words: '3', min: 5000 },
  o10: { label: 'Over 10K words', len: '10', words: '4', min: 10000 },
  o20: { label: 'Over 20K words', len: '20', words: '4', min: 20000 },
  o30: {
    label: 'Over 30K words',
    len: '20',
    words: '5',
    partly: true,
    min: 30000,
  },
  o40: { label: 'Over 40K words', len: '40', words: '5', min: 40000 },
  o50: {
    label: 'Over 50K words',
    len: '40',
    words: '6',
    partly: true,
    min: 50000,
  },
  o60: { label: 'Over 60K words', len: '60', words: '6', min: 60000 },
  o100: { label: 'Over 100K words', len: '100', words: '6', min: 100000 },
  o150: {
    label: 'Over 150K words',
    len: '100',
    words: '7',
    partly: true,
    min: 150000,
  },
  o300: {
    label: 'Over 300K words',
    len: '100',
    words: '8',
    partly: true,
    min: 300000,
  },
};

/** The site's time ranges, by its own numbers; those over 10 are publishing. */
const DAYS: Record<string, number> = { 1: 1, 2: 7, 3: 31, 4: 183, 5: 366 };

const RATINGS: Record<string, string[]> = {
  103: ['K', 'K+', 'T'],
  102: ['K', 'K+'],
  1: ['K'],
  2: ['K+'],
  3: ['T'],
  4: ['M'],
};

const SECTIONS: Record<string, string> = {
  anime: 'Anime and manga',
  book: 'Books',
  cartoon: 'Cartoons',
  comic: 'Comics',
  game: 'Games',
  misc: 'Miscellaneous',
  movie: 'Movies',
  play: 'Plays and musicals',
  tv: 'TV shows',
};

/** The site's biggest fandoms, as in their addresses, to suggest at once. */
const FANDOMS: Record<string, string> = {
  book: 'Harry-Potter Twilight Percy-Jackson-and-the-Olympians Lord-of-the-Rings Hunger-Games Warriors Shadowhunter-Chronicles Maximum-Ride Hobbit Chronicles-of-Narnia Phantom-of-the-Opera A-Song-of-Ice-and-Fire Gossip-Girl Outsiders Vampire-Academy Divergent-Trilogy Song-of-the-Lioness Inheritance-Cycle Silmarillion Pride-and-Prejudice Janet-Evanovich Artemis-Fowl Fairy-Tales Animorphs Les-Miserables Gallagher-Girls Sherlock-Holmes Alex-Rider Bible Fifty-Shades-Trilogy Sookie-Stackhouse-Southern-Vampire-Mysteries Clique Vampires Peter-Pan Maze-Runner-Trilogy 39-Clues Redwall Skulduggery-Pleasant-series Ranger-s-Apprentice Discworld',
  anime:
    'Naruto Inuyasha Hetalia Bleach Fairy-Tail Yu-Gi-Oh Dragon-Ball-Z Fullmetal-Alchemist Digimon Sailor-Moon One-Piece Gundam-Wing-AC RWBY Death-Note Katekyo-Hitman-Reborn My-Hero-Academia Attack-on-Titan Card-Captor-Sakura Yu-Yu-Hakusho Kuroko-s-Basketball Prince-of-Tennis Ouran-High-School-Host-Club Black-Butler Beyblade Soul-Eater D-Gray-Man Saint-Seiya Fruits-Basket Ranma Rurouni-Kenshin Detective-Conan-Case-Closed Gakuen-Alice Vampire-Knight Haikyu Shugo-Chara Shaman-King Evangelion Fate-stay-night Code-Geass Durarara Gundam-Seed Hellsing Yu-Gi-Oh-GX Gravitation Hunter-X-Hunter Free-Iwatobi-Swim-Club Tsubasa-Chronicle Saiyuki Inazuma-Eleven-%E3%82%A4%E3%83%8A%E3%82%BA%E3%83%9E%E3%82%A4%E3%83%AC%E3%83%96%E3%83%B3 Weiss-Kreuz High-School-DxD Love-Live-series Tokyo-Mew-Mew Yuri-on-Ice Gintama Slayers Candy-Candy Kyo-kara-Maoh Mysterious-Play Sword-Art-Online Mai-HiME D-N-Angel Yu-Gi-Oh-5D-s Pandora-Hearts Ghost-Hunt Skip-Beat Escaflowne Assassination-Classroom Eyeshield-21 Blue-Exorcist',
  movie:
    'Star-Wars Avengers Pirates-of-the-Caribbean How-to-Train-Your-Dragon X-Men-The-Movie High-School-Musical Rise-of-the-Guardians Star-Trek-2009 Frozen Thor Labyrinth Captain-America Pitch-Perfect Transformers Newsies Batman-Begins-Dark-Knight Camp-Rock Zootopia Kung-Fu-Panda Lion-King Tangled Descendants-2015 Inception Aliens-Predator Big-Hero-6 Matrix Fast-and-the-Furious Titanic Sweeney-Todd Godzilla Jurassic-Park Alice-in-Wonderland-2010 Wreck-It-Ralph James-Bond Alpha-and-Omega Covenant Beauty-and-the-Beast Sky-High Cars King-Arthur',
  tv: 'Supernatural Glee Doctor-Who Sherlock Once-Upon-a-Time Buffy-The-Vampire-Slayer NCIS Vampire-Diaries Criminal-Minds Stargate-SG-1 CSI Merlin Teen-Wolf Castle Power-Rangers House-M-D Bones Grey-s-Anatomy Walking-Dead Law-and-Order-SVU Stargate-Atlantis Gilmore-Girls Torchwood Degrassi Victorious Smallville Big-Time-Rush One-Tree-Hill Charmed iCarly X-Files Game-of-Thrones Hannah-Montana Pretty-Little-Liars StarTrek-Voyager CSI-New-York 100 Lost Downton-Abbey Mentalist',
  game: 'Pok%C3%A9mon Kingdom-Hearts Sonic-the-Hedgehog Final-Fantasy-VII Legend-of-Zelda Dragon-Age Mass-Effect Fire-Emblem Resident-Evil Super-Smash-Brothers Final-Fantasy-VIII Elder-Scrolls-series Mario Undertale Persona-Series Halo Harvest-Moon Ace-Attorney-series Fallout Five-Nights-at-Freddy-s Assassin-s-Creed Warcraft Minecraft League-of-Legends Mega-Man Warhammer Star-Wars Devil-May-Cry Tales-of-Symphonia Final-Fantasy-X Danganronpa Overwatch Tekken Genshin-Impact Star-Fox Final-Fantasy-XIII Final-Fantasy-I-VI Team-Fortress-2 Final-Fantasy-X-2 Spyro-the-Dragon',
  cartoon:
    'Avatar-Last-Airbender Teen-Titans My-Little-Pony Transformers-Beast-Wars Miraculous-Tales-of-Ladybug-Cat-Noir Danny-Phantom South-Park Young-Justice Ninja-Turtles Total-Drama-series X-Men-Evolution Legend-of-Korra Gravity-Falls Invader-Zim Kim-Possible Loud-House Adventure-Time Steven-Universe Powerpuff-Girls Ben-10 Code-Lyoko Phineas-and-Ferb Hey-Arnold Voltron-Legendary-Defender Ninjago Winx-Club Star-Wars-The-Clone-Wars Teenage-Mutant-Ninja-Turtles Codename-Kids-Next-Door Ed-Edd-n-Eddy Xiaolin-Showdown Alvin-and-the-Chipmunks Disney Star-Vs-The-Forces-of-Evil Scooby-Doo SpongeBob-SquarePants Penguins-of-Madagascar Star-Wars-Rebels Fairly-OddParents Oggy-and-the-Cockroaches',
  comic:
    'Batman Homestuck X-Men Spider-Man Justice-League Marvel DC-Superheroes Iron-Man Avengers Teen-Titans Jhonen-Vasquez Superman Hellboy Peanuts Umbrella-Academy Nightwing Watchmen Calvin-Hobbes V-for-Vendetta Sandman Young-Justice Deadpool Young-Avengers Supergirl Adventures-of-Tintin Garfield Hanna-is-not-a-Boy-s-Name Legion-of-Super-Heroes Flash ElfQuest Teenage-Mutant-Ninja-Turtles Kick-Ass DC-Elseworlds Thor Captain-America Losers Green-Lantern Ultimate-Marvel Scott-Pilgrim Johnny-the-Homicidal-Maniac',
  play: 'Screenplays RENT Wicked Les-Mis%C3%A9rables Cats Shakespeare Hamilton Newsies Starship Spring-Awakening 13 Dr-Horrible-s-Sing-Along-Blog We-Will-Rock-You Next-to-Normal Love-Never-Dies',
  misc: 'Wrestling Misc-Books X-overs Vocaloid Misc-Plays-Musicals Web-Shows Misc-Tv-Shows Misc-Movies Anime-X-overs Misc-Anime-Manga Misc-Games Mythology Parodies-and-Spoofs Book-X-overs Buffy-X-overs',
};

/** How many of the site's pages one list page may read to find a match. */
const PAGES_PER_LIST = 4;

type Row = {
  novel: Plugin.NovelItem;
  fandom: string;
  rating: string;
  language: string;
  genres: string[];
  words: number;
  published: number;
  updated: number;
  characters: string[];
  pairings: string[][];
  complete: boolean;
  /** Whether its details could be read; if not, it is never left out. */
  known: boolean;
};

type Option = { name: string; value: string };
type FandomForm = { id: string; characters: Option[]; worlds: Option[] };
type Keep = (row: Row) => boolean;

/** Compares names without case, accents, spaces, punctuation or "The". */
const plain = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^\s*the[\s-]+/, '')
    .replace(/[\s._'’`´:;,&!?()[\]/+-]+/g, '');

const words = (name: string) =>
  name
    .split(/[\s.]+/)
    .map(plain)
    .filter(Boolean);

/** Whether `Harry Potter` or `harry` means the site's `Harry P.` */
const sameCharacter = (asked: string, name: string): boolean => {
  if (plain(asked) === plain(name)) return true;
  const theirs = words(name);
  let whole = false;
  return (
    words(asked).every(word =>
      theirs.some(their => {
        if (their === word && word.length > 1) whole = true;
        return their === word || (their.length === 1 && word[0] === their);
      }),
    ) && whole
  );
};

const list = (text: string | undefined) =>
  (text || '')
    .split(/[,;\n]/)
    .map(part => part.trim())
    .filter(Boolean);

const FANDOM_SECTIONS =
  /^(?:anime|book|cartoon|comic|game|misc|movie|play|tv)\/[^/]+$/;

/** `Harry-Potter-Crossovers/224/0`, or two fandoms' numbers. */
const CROSSOVERS = /^[^/]+[-_]Crossovers\/(\d+)\/\d+$/i;
const CROSSOVERS_END = /[-_]Crossovers\/\d+\/\d+$/i;

type Chosen = {
  rating: string;
  language: string;
  status: string;
  genre: string;
  genre2: string;
  noGenre: string;
  length?: (typeof LENGTHS)[string];
  characters: string[];
  noCharacters: string[];
  pairing: boolean;
  date: 'published' | 'updated';
  since: number;
};

const choices = (all: string, values: Record<string, string>) => [
  { label: all, value: '' },
  ...Object.keys(values).map(label => ({ label, value: values[label] })),
];

class FanFictionNetPlugin implements Plugin.PluginBase {
  id = 'fanfictionnet';
  name = 'FanFiction.net';
  icon = 'src/en/fanfictionnet/icon.png';
  site = 'https://m.fanfiction.net/';
  version = '1.3.0';

  /** Where each page of the list on screen starts among the site's pages. */
  private listing = {
    key: '',
    starts: {} as Record<number, number>,
    firsts: {} as Record<number, string>,
  };
  private forms: Record<string, FandomForm> = {};
  private summaries: Record<string, string> = {};
  private recentPages: { url: string; html: string; time: number }[] = [];

  /** Says what the app was given instead, so that a report can be acted on. */
  private noPage(url: string, seen: string, started: number): Error {
    const seconds = Math.round((Date.now() - started) / 1000);
    const address = url.replace(this.site, '/');
    return createPluginError(PluginError.Captcha, {
      status: 403,
      message: `FanFiction.net did not give this page. Open it in the WebView, then try again. [${this.version} ${address} ${seconds}s: ${seen}]`,
      url,
    });
  }

  private async load(url: string): Promise<string> {
    const started = Date.now();
    if (typeof fetchViaWebview !== 'function') {
      const response = await fetchApi(url);
      checkResponse(response);
      const html = await response.text();
      assertNoChallenge(html, url, response.url);
      return html;
    }
    let html: string;
    try {
      const res = await fetchViaWebview(url, {
        waitForSelector: PAGE_READY,
        timeoutMs: WEBVIEW_TIMEOUT_MS,
      });
      html = res.html;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw this.noPage(url, reason, started);
    }
    const $ = parseHTML(html);
    if (!$(PAGE_READY).length) {
      const title = $('title').first().text().trim() || 'no title';
      throw this.noPage(url, `"${title}"`, started);
    }
    return html;
  }

  private async page(url: string): Promise<CheerioAPI> {
    const now = Date.now();
    this.recentPages = this.recentPages.filter(
      page => now - page.time < RECENT_PAGE_MS,
    );
    const recent = this.recentPages.find(page => page.url === url);
    if (recent) return parseHTML(recent.html);
    const html = await this.load(url);
    this.recentPages = [
      { url, html, time: Date.now() },
      ...this.recentPages,
    ].slice(0, RECENT_PAGES);
    return parseHTML(html);
  }

  private storyId(link: string | undefined): string | undefined {
    return link?.match(/(?:^|\/)s\/(\d+)(?:[/?#]|$)/)?.[1];
  }

  private rows($: CheerioAPI): Row[] {
    const rows: Row[] = [];
    const seen = new Set<string>();
    $(PAGE_READY)
      .find('a[href*="/s/"]')
      .each((_, el) => {
        const link = $(el);
        const id = this.storyId(link.attr('href'));
        const name = link.text().trim();
        // A second link, "»", goes to the story's last chapter.
        if (!id || !name || name === '»' || seen.has(id)) return;
        seen.add(id);
        const row = link.closest('.bs').clone();
        const details = row.find('.gray').first();
        const complete = row.find('img[src*="script-attribute-c"]').length > 0;
        rows.push({
          novel: { name, path: `s/${id}` },
          complete,
          ...this.details($, details),
        });
        row.find('a, img, .gray').remove();
        const summary = row
          .text()
          .replace(/\s+/g, ' ')
          .replace(/^\s*by\s/, '')
          .trim();
        if (summary) this.summaries[id] = summary;
      });
    return rows;
  }

  /**
   * "Harry Potter, T, English, Humor & Drama, chapters: 9, words: 17k+, favs: 1,
   * follows: 2, updated: Aug 5, published: Jul 7, [Harry P., Ginny W.] Ron W."
   * A fandom's own list leaves the fandom out.
   */
  private details($: CheerioAPI, el: ReturnType<CheerioAPI>) {
    const times = el
      .find('span[data-xutime]')
      .map((_, span) => parseInt($(span).attr('data-xutime') || '', 10))
      .toArray()
      .filter(time => !isNaN(time));
    el.find('span[data-xutime]').replaceWith('|');
    const text = el.text().replace(/\s+/g, ' ').trim();
    const main = text.match(
      /^(?:(.*?), )?(?:Rated: )?(K\+?|T|M), ([^,]+), (?:([^,:]+), )?(?:chapters: [^,]+, )?words: ([\d.,]*\d)([km]?)/i,
    );
    const unit = main?.[6].toLowerCase();
    const cast = text.indexOf('|') === -1 ? '' : text.replace(/^.*\|/, '');
    const names = (part: string) =>
      list(part.replace(/[[\]]/g, ',')).filter(
        name => !/^complete$/i.test(name),
      );
    return {
      known: !!main,
      fandom: main?.[1] || '',
      rating: main?.[2].toUpperCase() || '',
      language: main?.[3].trim() || '',
      genres: (main?.[4] || 'General').split(' & ').map(genre => genre.trim()),
      words:
        Number((main?.[5] || '0').replace(/,/g, '')) *
        (unit === 'k' ? 1000 : unit === 'm' ? 1000000 : 1),
      published: times.length ? Math.min(...times) : 0,
      updated: times.length ? Math.max(...times) : 0,
      characters: names(cast),
      pairings: (cast.match(/\[[^\]]*\]/g) || []).map(names),
    };
  }

  /**
   * One page of a list. The site ignores some filters it shows, so `keep` does
   * their work, reading on when a page has no match. `ended` tells that no later
   * story can match, in a list sorted by date.
   */
  private async listed(
    key: string,
    pageNo: number,
    load: (sitePage: number) => Promise<CheerioAPI>,
    keep?: Keep,
    ended?: Keep,
  ): Promise<Plugin.NovelItem[]> {
    if (pageNo === 1 || this.listing.key !== key) {
      this.listing = { key, starts: {}, firsts: {} };
    }
    const { starts, firsts } = this.listing;
    let sitePage = pageNo in starts ? starts[pageNo] : pageNo;
    // 0 marks the end.
    if (!sitePage) return [];
    let novels: Plugin.NovelItem[] = [];
    for (let read = 0; read < PAGES_PER_LIST && sitePage; read++) {
      const rows = this.rows(await load(sitePage));
      const first = rows.length ? rows[0].novel.path : '';
      firsts[sitePage] = first;
      // The site answers a page past the last one with that one.
      if (!first || firsts[sitePage - 1] === first) {
        sitePage = 0;
        break;
      }
      novels = rows.filter(row => !keep || keep(row)).map(row => row.novel);
      sitePage = ended && rows.some(ended) ? 0 : sitePage + 1;
      if (novels.length || !keep) break;
    }
    starts[pageNo + 1] = novels.length ? sitePage : 0;
    return novels;
  }

  /** The path in a fandom's address, if this is one. */
  private fandomPath(input: string): string | undefined {
    const path = input
      .trim()
      .replace(/^https?:\/\/(?:www\.|m\.)?fanfiction\.net/i, '')
      .replace(/[?#].*$/, '')
      .replace(/^\/+|\/+$/g, '');
    return FANDOM_SECTIONS.test(path) || CROSSOVERS.test(path)
      ? path
      : undefined;
  }

  private bigFandoms(asked: string, section = ''): string[] {
    const wanted = plain(asked);
    const found: { path: string; rank: number }[] = [];
    if (!wanted) return [];
    Object.keys(FANDOMS).forEach(key => {
      if (section && section !== key) return;
      FANDOMS[key].split(' ').forEach(slug => {
        const at = plain(decodeURIComponent(slug)).indexOf(wanted);
        if (at === -1) return;
        const same = plain(decodeURIComponent(slug)) === wanted;
        found.push({ path: `${key}/${slug}`, rank: same ? 0 : at ? 2 : 1 });
      });
    });
    return [0, 1, 2].reduce<string[]>(
      (paths, rank) =>
        paths.concat(
          found.filter(item => item.rank === rank).map(item => item.path),
        ),
      [],
    );
  }

  /** Finds the fandom that was typed, by its address or by its name. */
  private async findFandom(input: string, section: string): Promise<string> {
    const asked = input.trim();
    if (!asked) return '';
    const path = this.fandomPath(asked);
    if (path) return path;
    const wanted = plain(asked);
    const big = this.bigFandoms(asked, section);
    const isSame = (item: string) =>
      plain(decodeURIComponent(item.replace(/^.*\//, ''))) === wanted;
    if (big.length && (isSame(big[0]) || !section)) return big[0];
    if (!section) {
      throw createPluginError(PluginError.InvalidResponse, {
        message: `"${asked}" is not one of the biggest fandoms. Choose its section too (such as Books or Anime and manga), or paste the address of its page.`,
      });
    }
    // The site lists a section's fandoms by their first letter.
    const letter = asked.replace(/^the\s+/i, '')[0].toLowerCase();
    const $ = await this.page(
      `${this.site}${section}/${/[a-z]/.test(letter) ? `?l=${letter}` : ''}`,
    );
    const found: { path: string; name: string }[] = [];
    $(PAGE_READY)
      .find(`a[href*="/${section}/"]`)
      .each((_, el) => {
        const link = this.fandomPath($(el).attr('href') || '');
        const name = plain($(el).text());
        if (link && name) found.push({ path: link, name });
      });
    const match =
      found.find(item => item.name === wanted) ||
      found.find(item => item.name.indexOf(wanted) === 0) ||
      found.find(item => item.name.indexOf(wanted) !== -1);
    if (match) return match.path;
    if (big.length) return big[0];
    throw createPluginError(PluginError.InvalidResponse, {
      message: `FanFiction.net has no "${asked}" under ${SECTIONS[section]}. Try another section, or paste the address of its page.`,
    });
  }

  /** Remembers the numbers a fandom's own page has for its characters. */
  private readForm(fandom: string, $: CheerioAPI) {
    const options = (name: string): Option[] =>
      $(`select[name="${name}"] option`)
        .map((_, el) => ({
          name: $(el).text().trim(),
          value: $(el).attr('value') || '0',
        }))
        .toArray()
        .filter(option => option.value !== '0');
    const link = $('a[href*="/crossovers/"]').first().attr('href') || '';
    const id =
      fandom.match(CROSSOVERS)?.[1] ||
      link.match(/\/crossovers\/[^/]+\/(\d+)/)?.[1] ||
      $.html().match(/\bcid1\s*[:=]\s*(\d+)/)?.[1] ||
      '';
    const form = { id, characters: options('c1'), worlds: options('v1') };
    if (id || form.characters.length) this.forms[fandom] = form;
  }

  private async form(fandom: string): Promise<FandomForm> {
    if (!this.forms[fandom]) {
      const $ = await this.page(`${this.site}${fandom}/?&srt=4&r=10`);
      this.readForm(fandom, $);
    }
    const form = this.forms[fandom];
    if (!form) {
      throw createPluginError(PluginError.InvalidResponse, {
        message: `FanFiction.net shows no filters for ${fandom}.`,
      });
    }
    return form;
  }

  private pick(kind: string, asked: string, options: Option[]): string {
    const exact = options.find(option => plain(option.name) === plain(asked));
    const close = options
      .filter(option => sameCharacter(asked, option.name))
      .sort((a, b) => words(a.name).length - words(b.name).length)[0];
    const option = exact || close;
    if (option) return option.value;
    const some = options.slice(0, 3).map(item => item.name);
    throw createPluginError(PluginError.InvalidResponse, {
      message: `This fandom has no ${kind} "${asked}".${some.length ? ` The site writes them like ${some.join(', ')}.` : ''}`,
    });
  }

  /** What the filters ask of a story, except what `done` already asked for. */
  private keep(chosen: Chosen, done: string[]): Keep | undefined {
    const tests: Record<string, Keep | false | undefined> = {
      rating:
        !!RATINGS[chosen.rating] &&
        (row => RATINGS[chosen.rating].indexOf(row.rating) !== -1),
      language:
        !!chosen.language &&
        (row => LANGUAGES[row.language] === chosen.language),
      status:
        !!chosen.status && (row => row.complete === (chosen.status === '2')),
      length:
        !!chosen.length &&
        (row =>
          row.words >= (chosen.length?.min || 0) &&
          row.words < (chosen.length?.max || Infinity)),
      genre:
        !!chosen.genre &&
        (row => row.genres.some(name => GENRES[name] === chosen.genre)),
      genre2:
        !!chosen.genre2 &&
        (row => row.genres.some(name => GENRES[name] === chosen.genre2)),
      noGenre:
        !!chosen.noGenre &&
        (row => !row.genres.some(name => GENRES[name] === chosen.noGenre)),
      characters:
        !!chosen.characters.length &&
        (row => {
          const has = (names: string[]) =>
            chosen.characters.every(asked =>
              names.some(name => sameCharacter(asked, name)),
            );
          return chosen.pairing ? row.pairings.some(has) : has(row.characters);
        }),
      noCharacters:
        !!chosen.noCharacters.length &&
        (row =>
          !chosen.noCharacters.some(asked =>
            row.characters.some(name => sameCharacter(asked, name)),
          )),
      time: !!chosen.since && (row => row[chosen.date] >= chosen.since),
    };
    const used = Object.keys(tests)
      .filter(name => done.indexOf(name) === -1)
      .map(name => tests[name])
      .filter((test): test is Keep => !!test);
    if (!used.length) return undefined;
    return row => !row.known || used.every(test => test(row));
  }

  async popularNovels(
    pageNo: number,
    {
      showLatestNovels,
      filters,
    }: Plugin.PopularNovelsOptions<typeof this.filters>,
  ): Promise<Plugin.NovelItem[]> {
    const value = (
      name: 'rating' | 'language' | 'status' | 'genre' | 'genre2' | 'noGenre',
    ) => filters?.[name]?.value || '';
    const time = filters?.time?.value || '';
    const days = DAYS[Number(time) % 10];
    const chosen: Chosen = {
      rating: value('rating'),
      language: value('language'),
      status: value('status'),
      genre: value('genre'),
      genre2: value('genre2'),
      noGenre: value('noGenre'),
      length: LENGTHS[filters?.length?.value || ''],
      characters: list(filters?.characters?.value),
      noCharacters: list(filters?.noCharacters?.value),
      pairing: !!filters?.pairing?.value,
      date: Number(time) > 10 ? 'published' : 'updated',
      since: days ? Math.floor(Date.now() / 1000) - days * 86400 : 0,
    };
    // A time range is read from the top of a list sorted by that date.
    const byDate = chosen.date === 'updated' ? '1' : '2';
    const ended: Keep | undefined = chosen.since
      ? row =>
          row.known && row[chosen.date] > 0 && row[chosen.date] < chosen.since
      : undefined;
    const sort = days
      ? byDate
      : showLatestNovels
        ? '1'
        : filters?.sort?.value || '4';

    const title = filters?.title?.value?.trim() || '';
    const author = filters?.author?.value?.trim() || '';
    const crossovers = filters?.crossovers?.value || '';
    const fandom = await this.findFandom(
      filters?.fandom?.value || '',
      filters?.section?.value || '',
    );
    const inFandom: Keep | undefined = fandom
      ? row =>
          !row.fandom ||
          plain(row.fandom).indexOf(
            plain(
              decodeURIComponent(
                fandom.replace(CROSSOVERS_END, '').replace(/^.*\//, ''),
              ),
            ),
          ) !== -1
      : undefined;

    if (author) {
      const keep = this.keep(chosen, []);
      return this.byAuthor(
        author,
        title,
        pageNo,
        row => (!keep || keep(row)) && (!inFandom || inFandom(row)),
      );
    }
    if (title) {
      let extra = '';
      const add = (name: string, param: string | undefined) => {
        if (param) extra += `&${name}=${param}`;
      };
      const done = ['rating', 'language', 'status', 'genre'];
      const id = fandom ? (await this.form(fandom)).id : '';
      add('categoryid', id);
      const keep = this.keep(chosen, done);
      if (chosen.rating !== '10') add('censorid', chosen.rating);
      add('languageid', chosen.language);
      add('statusid', chosen.status);
      add('genreid', chosen.genre);
      add('words', chosen.length?.words);
      add('formatid', crossovers || (CROSSOVERS.test(fandom) ? '1' : ''));
      add('sort', { 1: 'dateupdate', 2: 'datesubmit' }[sort]);
      return this.byTitle(
        title,
        pageNo,
        extra,
        filters?.match?.value || 'title',
        // Without the fandom's number, the rows themselves tell.
        inFandom && !id ? row => (!keep || keep(row)) && inFandom(row) : keep,
        ended,
      );
    }
    if (!fandom) {
      // Without a fandom the site only offers "Just In", which is one page.
      if (pageNo > 1) return [];
      const keep = this.keep(chosen, []);
      return this.rows(await this.page(`${this.site}j/0/2/0/`))
        .filter(row => !keep || keep(row))
        .map(row => row.novel);
    }
    return this.byFandom(fandom, pageNo, chosen, sort, {
      crossovers,
      world: filters?.world?.value?.trim() || '',
      time,
      ended,
    });
  }

  private async byFandom(
    fandom: string,
    pageNo: number,
    chosen: Chosen,
    sort: string,
    more: { crossovers: string; world: string; time: string; ended?: Keep },
  ): Promise<Plugin.NovelItem[]> {
    let path = fandom;
    // A fandom's page has no crossovers; they are on a page of their own.
    if (more.crossovers === '1' && !CROSSOVERS.test(fandom)) {
      const { id } = await this.form(fandom);
      if (!id) {
        throw createPluginError(PluginError.InvalidResponse, {
          message: 'FanFiction.net lists no crossovers for this fandom.',
        });
      }
      path = `${fandom.replace(/^.*\//, '')}-Crossovers/${id}/0`;
    }
    let query = `srt=${sort}&r=${chosen.rating || '10'}`;
    const add = (name: string, param: string | undefined) => {
      if (param) query += `&${name}=${param}`;
    };
    add('g1', chosen.genre);
    add('g2', chosen.genre2);
    add('_g1', chosen.noGenre);
    add('lan', chosen.language);
    add('len', chosen.length?.len);
    add('t', more.time);
    add('s', chosen.status);
    const done = ['rating', 'language', 'status', 'genre', 'genre2'];
    if (chosen.length && !chosen.length.partly) {
      done.push('length');
    }
    if (chosen.characters.length || more.world) {
      const form = await this.form(path);
      chosen.characters.slice(0, 4).forEach((name, index) => {
        add(`c${index + 1}`, this.pick('character', name, form.characters));
      });
      if (more.world) add('v1', this.pick('world', more.world, form.worlds));
      if (chosen.pairing && chosen.characters.length > 1) add('pm', '1');
      if (chosen.characters.length <= 4) done.push('characters');
    }
    const address = `${path}/?${query}`;
    return this.listed(
      address,
      pageNo,
      async sitePage => {
        const $ = await this.page(`${this.site}${address}&p=${sitePage}`);
        this.readForm(path, $);
        return $;
      },
      this.keep(chosen, done),
      more.ended,
    );
  }

  private async search(
    type: 'story' | 'writer',
    keywords: string,
    pageNo: number,
    match = 'title',
    extra = '',
  ): Promise<CheerioAPI> {
    // Otherwise summaries match too, and bury the story that was asked for.
    const where = type === 'story' ? `&match=${match}` : '';
    return this.page(
      `${this.site}search/?ready=1&keywords=${encodeURIComponent(keywords)}&type=${type}${where}${extra}&ppage=${pageNo}`,
    );
  }

  private async byTitle(
    title: string,
    pageNo: number,
    extra = '',
    match = 'title',
    keep?: Keep,
    ended?: Keep,
  ): Promise<Plugin.NovelItem[]> {
    return this.listed(
      `${match} ${title} ${extra}`,
      pageNo,
      sitePage => this.search('story', title, sitePage, match, extra),
      keep,
      ended,
    );
  }

  /**
   * The site finds writers, not their stories, so page 1 is the stories of the
   * closest writer, page 2 those of the next one, and so on. When a name is
   * exactly the one asked for, only writers with that name are used.
   */
  private async byAuthor(
    author: string,
    title: string,
    pageNo: number,
    keep?: Keep,
  ): Promise<Plugin.NovelItem[]> {
    const linkedId = author.match(/fanfiction\.net\/u\/(\d+)/i)?.[1];
    let ids = linkedId ? [linkedId] : [];
    if (!linkedId) {
      const $ = await this.search('writer', author, 1);
      const simple = (name: string) =>
        name.toLowerCase().replace(/[\s._'-]+/g, '');
      const writers: { id: string; exact: boolean }[] = [];
      $(PAGE_READY)
        .find('a[href*="/u/"]')
        .each((_, link) => {
          const match = $(link)
            .attr('href')
            ?.match(/\/u\/(\d+)(?:\/([^/?#]+))?/);
          if (!match || writers.some(writer => writer.id === match[1])) return;
          // The link's text may hold more than the name; its address does not.
          const names = [$(link).text(), match[2] || ''].map(simple);
          writers.push({
            id: match[1],
            exact: names.indexOf(simple(author)) !== -1,
          });
        });
      const exact = writers.filter(writer => writer.exact);
      ids = (exact.length ? exact : writers).map(writer => writer.id);
    }
    const id = ids[pageNo - 1];
    if (!id) return [];
    const rows = this.rows(await this.page(`${this.site}u/${id}/?a=s`));
    const wanted = title.toLowerCase();
    return rows
      .filter(row => row.novel.name.toLowerCase().indexOf(wanted) !== -1)
      .filter(row => !keep || keep(row))
      .map(row => row.novel);
  }

  /** Suggests fandoms while one is typed, without loading anything. */
  async getFilterSuggestions(filterKey: string, query: string) {
    if (filterKey !== 'fandom') return [];
    return this.bigFandoms(query).map(path => {
      const [section, slug] = path.split('/');
      const name = decodeURIComponent(slug).replace(/-/g, ' ');
      return { label: `${name} (${SECTIONS[section]})`, value: path };
    });
  }

  /** Looks for titles; `author: name` looks for a writer's stories instead. */
  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    const term = searchTerm.trim();
    const story = term.match(
      /fanfiction\.net\/s\/(\d+)(?:\/\d+)?(?:\/([^/?#\s]+))?/i,
    );
    if (story) {
      if (pageNo > 1) return [];
      const path = `s/${story[1]}`;
      // The link names the story, so it can be offered without loading it.
      if (story[2]) return [{ name: story[2].replace(/-+/g, ' '), path }];
      const novel = await this.parseNovel(path);
      return [{ name: novel.name, path }];
    }
    const author = term.match(/^(?:author|by):\s*(.+)$/i)?.[1];
    if (author || /fanfiction\.net\/u\/\d+/i.test(term)) {
      return this.byAuthor(author || term, '', pageNo);
    }
    return this.byTitle(term, pageNo);
  }

  private async storyPage(
    id: string,
    chapter: string,
    notFound:
      | typeof PluginError.NovelNotFound
      | typeof PluginError.ChapterNotFound,
  ): Promise<CheerioAPI> {
    const url = `${this.site}s/${id}/${chapter}/`;
    const $ = await this.page(url);
    if (!$('#storycontent').length) {
      // The site answers a missing story or chapter with an ordinary page.
      const missing =
        /story not found|unable to locate story|chapter not found/i.test(
          $(PAGE_READY).text(),
        );
      throw createPluginError(
        missing ? notFound : PluginError.InvalidResponse,
        missing ? { status: 404, url } : { url },
      );
    }
    return $;
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const id = this.storyId(novelPath);
    if (!id) {
      throw createPluginError(PluginError.NovelNotFound, { url: novelPath });
    }
    const $ = await this.storyPage(id, '1', PluginError.NovelNotFound);
    const content = $(PAGE_READY).first();
    const heading = content.find('div[align="center"]').first();
    // "Rated: T, English, Mystery & Friendship, [A, B] C, Words: 142k+, ..."
    const details = content.text().replace(/\s+/g, ' ');
    const genres = (details.match(/Rated: [^,]+, [^,]+, ([^,]+),/)?.[1] || '')
      .split(' & ')
      .map(genre => genre.trim());
    const isGenres = genres.every(genre => genre in GENRES);
    // The first links after the heading are the section and the fandom.
    const fandoms = content
      .find('a')
      .filter((_, el) => {
        const href = ($(el).attr('href') || '')
          .replace(/^https?:\/\/[^/]+/, '')
          .replace(/^\/+|\/+$/g, '');
        return FANDOM_SECTIONS.test(href) || /crossovers?\//i.test(href);
      })
      .map((_, el) => $(el).text().trim())
      .toArray();
    const complete =
      /Status: Complete|, complete\b/i.test(details) ||
      content.find('img[src*="script-attribute-c"]').length > 0;

    const novel: Plugin.SourceNovel = {
      path: `s/${id}`,
      name: heading.find('b').first().text().trim() || 'Untitled',
      author: heading.find('a[href*="/u/"]').first().text().trim(),
      summary: this.summaries[id],
      status: complete ? NovelStatus.Completed : NovelStatus.Ongoing,
      genres: [...fandoms, ...(isGenres ? genres : [])]
        .filter(Boolean)
        .join(', '),
    };

    // The page links to the last chapter and has a list of numbers to jump to.
    let count = 1;
    $('a[href*="/s/"]').each((_, el) => {
      const link = ($(el).attr('href') || '').match(/\/s\/(\d+)\/(\d+)/);
      if (link && link[1] === id) count = Math.max(count, Number(link[2]));
    });
    $('select[name="jump"] option').each((_, el) => {
      count = Math.max(count, Number($(el).attr('value')) || 0);
    });
    const firstTitle = details.match(/ Chapter 1: (.+?)\s*$/)?.[1];
    const chapters: Plugin.ChapterItem[] = [];
    for (let number = 1; number <= count; number++) {
      chapters.push({
        name:
          number === 1 && firstTitle
            ? `Chapter 1: ${firstTitle}`
            : `Chapter ${number}`,
        path: `s/${id}/${number}`,
        chapterNumber: number,
      });
    }
    // Dates are given for the story only: first published, then last updated.
    const times = content
      .find('span[data-xutime]')
      .map((_, el) => parseInt($(el).attr('data-xutime') || '', 10))
      .toArray()
      .filter(time => !isNaN(time));
    if (times.length) {
      const iso = (time: number) => new Date(time * 1000).toISOString();
      chapters[0].releaseTime = iso(Math.min(...times));
      chapters[count - 1].releaseTime = iso(Math.max(...times));
    }
    novel.chapters = chapters;
    return novel;
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const id = this.storyId(chapterPath);
    const number = chapterPath.match(/s\/\d+\/(\d+)/)?.[1];
    if (!id || !number) {
      throw createPluginError(PluginError.ChapterNotFound, {
        url: chapterPath,
      });
    }
    const $ = await this.storyPage(id, number, PluginError.ChapterNotFound);
    const text = $('#storycontent').first();
    text
      .find('script, style, ins, iframe, .google-auto-placed, .adsbygoogle')
      .remove();
    if (!text.text().trim() && !text.find('img').length) {
      throw createPluginError(PluginError.EmptyContent);
    }
    return text.html() || '';
  }

  resolveUrl = (path: string, isNovel?: boolean) =>
    `${this.site}${path}${isNovel ? '/1/' : '/'}`;

  filters = {
    title: {
      label: 'Title',
      value: '',
      type: FilterTypes.TextInput,
    },
    match: {
      label: 'Look for the title in',
      value: 'title',
      options: [
        { label: 'Titles', value: 'title' },
        { label: 'Summaries', value: 'summary' },
        { label: 'Titles and summaries', value: 'any' },
      ],
      type: FilterTypes.Picker,
    },
    author: {
      label: 'Author',
      value: '',
      type: FilterTypes.TextInput,
    },
    fandom: {
      label: 'Fandom, such as Harry Potter',
      value: '',
      autocomplete: true,
      type: FilterTypes.TextInput,
    },
    section: {
      label: 'Section (for smaller fandoms)',
      value: '',
      options: [
        { label: 'Any', value: '' },
        ...Object.keys(SECTIONS).map(value => ({
          label: SECTIONS[value],
          value,
        })),
      ],
      type: FilterTypes.Picker,
    },
    sort: {
      label: 'Sort by',
      value: '4',
      options: [
        { label: 'Favorites', value: '4' },
        { label: 'Follows', value: '5' },
        { label: 'Reviews', value: '3' },
        { label: 'Update date', value: '1' },
        { label: 'Publish date', value: '2' },
      ],
      type: FilterTypes.Picker,
    },
    time: {
      label: 'Time range (sorts by date)',
      value: '',
      options: [
        { label: 'All', value: '' },
        { label: 'Updated within 24 hours', value: '1' },
        { label: 'Updated within 1 week', value: '2' },
        { label: 'Updated within 1 month', value: '3' },
        { label: 'Updated within 6 months', value: '4' },
        { label: 'Updated within 1 year', value: '5' },
        { label: 'Published within 24 hours', value: '11' },
        { label: 'Published within 1 week', value: '12' },
        { label: 'Published within 1 month', value: '13' },
        { label: 'Published within 6 months', value: '14' },
        { label: 'Published within 1 year', value: '15' },
      ],
      type: FilterTypes.Picker,
    },
    genre: {
      label: 'Genre',
      value: '',
      options: choices('All', GENRES),
      type: FilterTypes.Picker,
    },
    genre2: {
      label: 'Second genre',
      value: '',
      options: choices('All', GENRES),
      type: FilterTypes.Picker,
    },
    noGenre: {
      label: 'Without genre',
      value: '',
      options: choices('None', GENRES),
      type: FilterTypes.Picker,
    },
    rating: {
      label: 'Rating',
      value: '10',
      options: [
        { label: 'All', value: '10' },
        { label: 'K to T', value: '103' },
        { label: 'K to K+', value: '102' },
        { label: 'K', value: '1' },
        { label: 'K+', value: '2' },
        { label: 'T', value: '3' },
        { label: 'M', value: '4' },
      ],
      type: FilterTypes.Picker,
    },
    language: {
      label: 'Language',
      value: '',
      options: choices('All', LANGUAGES),
      type: FilterTypes.Picker,
    },
    length: {
      label: 'Length',
      value: '',
      options: [
        { label: 'All', value: '' },
        ...Object.keys(LENGTHS).map(value => ({
          label: LENGTHS[value].label,
          value,
        })),
      ],
      type: FilterTypes.Picker,
    },
    status: {
      label: 'Status',
      value: '',
      options: [
        { label: 'All', value: '' },
        { label: 'In progress', value: '1' },
        { label: 'Complete', value: '2' },
      ],
      type: FilterTypes.Picker,
    },
    crossovers: {
      label: 'Crossovers (not used with an author)',
      value: '',
      options: [
        { label: 'Any', value: '' },
        { label: 'Only crossovers', value: '1' },
        { label: 'No crossovers', value: '2' },
      ],
      type: FilterTypes.Picker,
    },
    characters: {
      label: 'Characters, with commas (Harry Potter, Ginny)',
      value: '',
      type: FilterTypes.TextInput,
    },
    pairing: {
      label: 'Those characters as a pairing',
      value: false,
      type: FilterTypes.Switch,
    },
    noCharacters: {
      label: 'Without characters, with commas',
      value: '',
      type: FilterTypes.TextInput,
    },
    world: {
      label: 'World (needs a fandom), such as Marauders',
      value: '',
      type: FilterTypes.TextInput,
    },
  } satisfies Filters;
}

export default new FanFictionNetPlugin();
