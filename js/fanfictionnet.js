"use strict";
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
var fetch_1 = require("@libs/fetch");
var filterInputs_1 = require("@libs/filterInputs");
var novelStatus_1 = require("@libs/novelStatus");
var pluginError_1 = require("@libs/pluginError");
var cheerio_1 = require("cheerio");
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
var WEBVIEW_TIMEOUT_MS = 30000;
/** Opening a story asks for the same page as its first chapter. */
var RECENT_PAGE_MS = 2 * 60 * 1000;
var RECENT_PAGES = 4;
var PAGE_READY = '#content';
/** The site's own numbers for its genres and languages. */
var GENRES = {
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
var LANGUAGES = {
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
var LENGTHS = {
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
var DAYS = { 1: 1, 2: 7, 3: 31, 4: 183, 5: 366 };
var RATINGS = {
    103: ['K', 'K+', 'T'],
    102: ['K', 'K+'],
    1: ['K'],
    2: ['K+'],
    3: ['T'],
    4: ['M'],
};
var SECTIONS = {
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
var FANDOMS = {
    book: 'Harry-Potter Twilight Percy-Jackson-and-the-Olympians Lord-of-the-Rings Hunger-Games Warriors Shadowhunter-Chronicles Maximum-Ride Hobbit Chronicles-of-Narnia Phantom-of-the-Opera A-Song-of-Ice-and-Fire Gossip-Girl Outsiders Vampire-Academy Divergent-Trilogy Song-of-the-Lioness Inheritance-Cycle Silmarillion Pride-and-Prejudice Janet-Evanovich Artemis-Fowl Fairy-Tales Animorphs Les-Miserables Gallagher-Girls Sherlock-Holmes Alex-Rider Bible Fifty-Shades-Trilogy Sookie-Stackhouse-Southern-Vampire-Mysteries Clique Vampires Peter-Pan Maze-Runner-Trilogy 39-Clues Redwall Skulduggery-Pleasant-series Ranger-s-Apprentice Discworld',
    anime: 'Naruto Inuyasha Hetalia Bleach Fairy-Tail Yu-Gi-Oh Dragon-Ball-Z Fullmetal-Alchemist Digimon Sailor-Moon One-Piece Gundam-Wing-AC RWBY Death-Note Katekyo-Hitman-Reborn My-Hero-Academia Attack-on-Titan Card-Captor-Sakura Yu-Yu-Hakusho Kuroko-s-Basketball Prince-of-Tennis Ouran-High-School-Host-Club Black-Butler Beyblade Soul-Eater D-Gray-Man Saint-Seiya Fruits-Basket Ranma Rurouni-Kenshin Detective-Conan-Case-Closed Gakuen-Alice Vampire-Knight Haikyu Shugo-Chara Shaman-King Evangelion Fate-stay-night Code-Geass Durarara Gundam-Seed Hellsing Yu-Gi-Oh-GX Gravitation Hunter-X-Hunter Free-Iwatobi-Swim-Club Tsubasa-Chronicle Saiyuki Inazuma-Eleven-%E3%82%A4%E3%83%8A%E3%82%BA%E3%83%9E%E3%82%A4%E3%83%AC%E3%83%96%E3%83%B3 Weiss-Kreuz High-School-DxD Love-Live-series Tokyo-Mew-Mew Yuri-on-Ice Gintama Slayers Candy-Candy Kyo-kara-Maoh Mysterious-Play Sword-Art-Online Mai-HiME D-N-Angel Yu-Gi-Oh-5D-s Pandora-Hearts Ghost-Hunt Skip-Beat Escaflowne Assassination-Classroom Eyeshield-21 Blue-Exorcist',
    movie: 'Star-Wars Avengers Pirates-of-the-Caribbean How-to-Train-Your-Dragon X-Men-The-Movie High-School-Musical Rise-of-the-Guardians Star-Trek-2009 Frozen Thor Labyrinth Captain-America Pitch-Perfect Transformers Newsies Batman-Begins-Dark-Knight Camp-Rock Zootopia Kung-Fu-Panda Lion-King Tangled Descendants-2015 Inception Aliens-Predator Big-Hero-6 Matrix Fast-and-the-Furious Titanic Sweeney-Todd Godzilla Jurassic-Park Alice-in-Wonderland-2010 Wreck-It-Ralph James-Bond Alpha-and-Omega Covenant Beauty-and-the-Beast Sky-High Cars King-Arthur',
    tv: 'Supernatural Glee Doctor-Who Sherlock Once-Upon-a-Time Buffy-The-Vampire-Slayer NCIS Vampire-Diaries Criminal-Minds Stargate-SG-1 CSI Merlin Teen-Wolf Castle Power-Rangers House-M-D Bones Grey-s-Anatomy Walking-Dead Law-and-Order-SVU Stargate-Atlantis Gilmore-Girls Torchwood Degrassi Victorious Smallville Big-Time-Rush One-Tree-Hill Charmed iCarly X-Files Game-of-Thrones Hannah-Montana Pretty-Little-Liars StarTrek-Voyager CSI-New-York 100 Lost Downton-Abbey Mentalist',
    game: 'Pok%C3%A9mon Kingdom-Hearts Sonic-the-Hedgehog Final-Fantasy-VII Legend-of-Zelda Dragon-Age Mass-Effect Fire-Emblem Resident-Evil Super-Smash-Brothers Final-Fantasy-VIII Elder-Scrolls-series Mario Undertale Persona-Series Halo Harvest-Moon Ace-Attorney-series Fallout Five-Nights-at-Freddy-s Assassin-s-Creed Warcraft Minecraft League-of-Legends Mega-Man Warhammer Star-Wars Devil-May-Cry Tales-of-Symphonia Final-Fantasy-X Danganronpa Overwatch Tekken Genshin-Impact Star-Fox Final-Fantasy-XIII Final-Fantasy-I-VI Team-Fortress-2 Final-Fantasy-X-2 Spyro-the-Dragon',
    cartoon: 'Avatar-Last-Airbender Teen-Titans My-Little-Pony Transformers-Beast-Wars Miraculous-Tales-of-Ladybug-Cat-Noir Danny-Phantom South-Park Young-Justice Ninja-Turtles Total-Drama-series X-Men-Evolution Legend-of-Korra Gravity-Falls Invader-Zim Kim-Possible Loud-House Adventure-Time Steven-Universe Powerpuff-Girls Ben-10 Code-Lyoko Phineas-and-Ferb Hey-Arnold Voltron-Legendary-Defender Ninjago Winx-Club Star-Wars-The-Clone-Wars Teenage-Mutant-Ninja-Turtles Codename-Kids-Next-Door Ed-Edd-n-Eddy Xiaolin-Showdown Alvin-and-the-Chipmunks Disney Star-Vs-The-Forces-of-Evil Scooby-Doo SpongeBob-SquarePants Penguins-of-Madagascar Star-Wars-Rebels Fairly-OddParents Oggy-and-the-Cockroaches',
    comic: 'Batman Homestuck X-Men Spider-Man Justice-League Marvel DC-Superheroes Iron-Man Avengers Teen-Titans Jhonen-Vasquez Superman Hellboy Peanuts Umbrella-Academy Nightwing Watchmen Calvin-Hobbes V-for-Vendetta Sandman Young-Justice Deadpool Young-Avengers Supergirl Adventures-of-Tintin Garfield Hanna-is-not-a-Boy-s-Name Legion-of-Super-Heroes Flash ElfQuest Teenage-Mutant-Ninja-Turtles Kick-Ass DC-Elseworlds Thor Captain-America Losers Green-Lantern Ultimate-Marvel Scott-Pilgrim Johnny-the-Homicidal-Maniac',
    play: 'Screenplays RENT Wicked Les-Mis%C3%A9rables Cats Shakespeare Hamilton Newsies Starship Spring-Awakening 13 Dr-Horrible-s-Sing-Along-Blog We-Will-Rock-You Next-to-Normal Love-Never-Dies',
    misc: 'Wrestling Misc-Books X-overs Vocaloid Misc-Plays-Musicals Web-Shows Misc-Tv-Shows Misc-Movies Anime-X-overs Misc-Anime-Manga Misc-Games Mythology Parodies-and-Spoofs Book-X-overs Buffy-X-overs',
};
/** How many of the site's pages one list page may read to find a match. */
var PAGES_PER_LIST = 4;
/** Compares names without case, accents, spaces, punctuation or "The". */
var plain = function (name) {
    return name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^\s*the[\s-]+/, '')
        .replace(/[\s._'’`´:;,&!?()[\]/+-]+/g, '');
};
var words = function (name) {
    return name
        .split(/[\s.]+/)
        .map(plain)
        .filter(Boolean);
};
/** Whether `Harry Potter` or `harry` means the site's `Harry P.` */
var sameCharacter = function (asked, name) {
    if (plain(asked) === plain(name))
        return true;
    var theirs = words(name);
    var whole = false;
    return (words(asked).every(function (word) {
        return theirs.some(function (their) {
            if (their === word && word.length > 1)
                whole = true;
            return their === word || (their.length === 1 && word[0] === their);
        });
    }) && whole);
};
var list = function (text) {
    return (text || '')
        .split(/[,;\n]/)
        .map(function (part) { return part.trim(); })
        .filter(Boolean);
};
var FANDOM_SECTIONS = /^(?:anime|book|cartoon|comic|game|misc|movie|play|tv)\/[^/]+$/;
/** `Harry-Potter-Crossovers/224/0`, or two fandoms' numbers. */
var CROSSOVERS = /^[^/]+[-_]Crossovers\/(\d+)\/\d+$/i;
var CROSSOVERS_END = /[-_]Crossovers\/\d+\/\d+$/i;
var choices = function (all, values) { return __spreadArray([
    { label: all, value: '' }
], Object.keys(values).map(function (label) { return ({ label: label, value: values[label] }); }), true); };
var FanFictionNetPlugin = /** @class */ (function () {
    function FanFictionNetPlugin() {
        var _this = this;
        this.id = 'fanfictionnet';
        this.name = 'FanFiction.net';
        this.icon = 'src/en/fanfictionnet/icon.png';
        this.site = 'https://m.fanfiction.net/';
        this.version = '1.3.0';
        /** Where each page of the list on screen starts among the site's pages. */
        this.listing = {
            key: '',
            starts: {},
            firsts: {},
        };
        this.forms = {};
        this.summaries = {};
        this.recentPages = [];
        this.resolveUrl = function (path, isNovel) {
            return "".concat(_this.site).concat(path).concat(isNovel ? '/1/' : '/');
        };
        this.filters = {
            title: {
                label: 'Title',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
            match: {
                label: 'Look for the title in',
                value: 'title',
                options: [
                    { label: 'Titles', value: 'title' },
                    { label: 'Summaries', value: 'summary' },
                    { label: 'Titles and summaries', value: 'any' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
            author: {
                label: 'Author',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
            fandom: {
                label: 'Fandom, such as Harry Potter',
                value: '',
                autocomplete: true,
                type: filterInputs_1.FilterTypes.TextInput,
            },
            section: {
                label: 'Section (for smaller fandoms)',
                value: '',
                options: __spreadArray([
                    { label: 'Any', value: '' }
                ], Object.keys(SECTIONS).map(function (value) { return ({
                    label: SECTIONS[value],
                    value: value,
                }); }), true),
                type: filterInputs_1.FilterTypes.Picker,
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
                type: filterInputs_1.FilterTypes.Picker,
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
                type: filterInputs_1.FilterTypes.Picker,
            },
            genre: {
                label: 'Genre',
                value: '',
                options: choices('All', GENRES),
                type: filterInputs_1.FilterTypes.Picker,
            },
            genre2: {
                label: 'Second genre',
                value: '',
                options: choices('All', GENRES),
                type: filterInputs_1.FilterTypes.Picker,
            },
            noGenre: {
                label: 'Without genre',
                value: '',
                options: choices('None', GENRES),
                type: filterInputs_1.FilterTypes.Picker,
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
                type: filterInputs_1.FilterTypes.Picker,
            },
            language: {
                label: 'Language',
                value: '',
                options: choices('All', LANGUAGES),
                type: filterInputs_1.FilterTypes.Picker,
            },
            length: {
                label: 'Length',
                value: '',
                options: __spreadArray([
                    { label: 'All', value: '' }
                ], Object.keys(LENGTHS).map(function (value) { return ({
                    label: LENGTHS[value].label,
                    value: value,
                }); }), true),
                type: filterInputs_1.FilterTypes.Picker,
            },
            status: {
                label: 'Status',
                value: '',
                options: [
                    { label: 'All', value: '' },
                    { label: 'In progress', value: '1' },
                    { label: 'Complete', value: '2' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
            crossovers: {
                label: 'Crossovers (not used with an author)',
                value: '',
                options: [
                    { label: 'Any', value: '' },
                    { label: 'Only crossovers', value: '1' },
                    { label: 'No crossovers', value: '2' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
            characters: {
                label: 'Characters, with commas (Harry Potter, Ginny)',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
            pairing: {
                label: 'Those characters as a pairing',
                value: false,
                type: filterInputs_1.FilterTypes.Switch,
            },
            noCharacters: {
                label: 'Without characters, with commas',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
            world: {
                label: 'World (needs a fandom), such as Marauders',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
        };
    }
    /** Says what the app was given instead, so that a report can be acted on. */
    FanFictionNetPlugin.prototype.noPage = function (url, seen, started) {
        var seconds = Math.round((Date.now() - started) / 1000);
        var address = url.replace(this.site, '/');
        return (0, pluginError_1.createPluginError)(pluginError_1.PluginError.Captcha, {
            status: 403,
            message: "FanFiction.net did not give this page. Open it in the WebView, then try again. [".concat(this.version, " ").concat(address, " ").concat(seconds, "s: ").concat(seen, "]"),
            url: url,
        });
    };
    FanFictionNetPlugin.prototype.load = function (url) {
        return __awaiter(this, void 0, void 0, function () {
            var started, response, html_1, html, res, error_1, reason, $, title;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        started = Date.now();
                        if (!(typeof fetch_1.fetchViaWebview !== 'function')) return [3 /*break*/, 3];
                        return [4 /*yield*/, (0, fetch_1.fetchApi)(url)];
                    case 1:
                        response = _a.sent();
                        (0, pluginError_1.checkResponse)(response);
                        return [4 /*yield*/, response.text()];
                    case 2:
                        html_1 = _a.sent();
                        (0, pluginError_1.assertNoChallenge)(html_1, url, response.url);
                        return [2 /*return*/, html_1];
                    case 3:
                        _a.trys.push([3, 5, , 6]);
                        return [4 /*yield*/, (0, fetch_1.fetchViaWebview)(url, {
                                waitForSelector: PAGE_READY,
                                timeoutMs: WEBVIEW_TIMEOUT_MS,
                            })];
                    case 4:
                        res = _a.sent();
                        html = res.html;
                        return [3 /*break*/, 6];
                    case 5:
                        error_1 = _a.sent();
                        reason = error_1 instanceof Error ? error_1.message : String(error_1);
                        throw this.noPage(url, reason, started);
                    case 6:
                        $ = (0, cheerio_1.load)(html);
                        if (!$(PAGE_READY).length) {
                            title = $('title').first().text().trim() || 'no title';
                            throw this.noPage(url, "\"".concat(title, "\""), started);
                        }
                        return [2 /*return*/, html];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.page = function (url) {
        return __awaiter(this, void 0, void 0, function () {
            var now, recent, html;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        now = Date.now();
                        this.recentPages = this.recentPages.filter(function (page) { return now - page.time < RECENT_PAGE_MS; });
                        recent = this.recentPages.find(function (page) { return page.url === url; });
                        if (recent)
                            return [2 /*return*/, (0, cheerio_1.load)(recent.html)];
                        return [4 /*yield*/, this.load(url)];
                    case 1:
                        html = _a.sent();
                        this.recentPages = __spreadArray([
                            { url: url, html: html, time: Date.now() }
                        ], this.recentPages, true).slice(0, RECENT_PAGES);
                        return [2 /*return*/, (0, cheerio_1.load)(html)];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.storyId = function (link) {
        var _a;
        return (_a = link === null || link === void 0 ? void 0 : link.match(/(?:^|\/)s\/(\d+)(?:[/?#]|$)/)) === null || _a === void 0 ? void 0 : _a[1];
    };
    FanFictionNetPlugin.prototype.rows = function ($) {
        var _this = this;
        var rows = [];
        var seen = new Set();
        $(PAGE_READY)
            .find('a[href*="/s/"]')
            .each(function (_, el) {
            var link = $(el);
            var id = _this.storyId(link.attr('href'));
            var name = link.text().trim();
            // A second link, "»", goes to the story's last chapter.
            if (!id || !name || name === '»' || seen.has(id))
                return;
            seen.add(id);
            var row = link.closest('.bs').clone();
            var details = row.find('.gray').first();
            var complete = row.find('img[src*="script-attribute-c"]').length > 0;
            rows.push(__assign({ novel: { name: name, path: "s/".concat(id) }, complete: complete }, _this.details($, details)));
            row.find('a, img, .gray').remove();
            var summary = row
                .text()
                .replace(/\s+/g, ' ')
                .replace(/^\s*by\s/, '')
                .trim();
            if (summary)
                _this.summaries[id] = summary;
        });
        return rows;
    };
    /**
     * "Harry Potter, T, English, Humor & Drama, chapters: 9, words: 17k+, favs: 1,
     * follows: 2, updated: Aug 5, published: Jul 7, [Harry P., Ginny W.] Ron W."
     * A fandom's own list leaves the fandom out.
     */
    FanFictionNetPlugin.prototype.details = function ($, el) {
        var times = el
            .find('span[data-xutime]')
            .map(function (_, span) { return parseInt($(span).attr('data-xutime') || '', 10); })
            .toArray()
            .filter(function (time) { return !isNaN(time); });
        el.find('span[data-xutime]').replaceWith('|');
        var text = el.text().replace(/\s+/g, ' ').trim();
        var main = text.match(/^(?:(.*?), )?(?:Rated: )?(K\+?|T|M), ([^,]+), (?:([^,:]+), )?(?:chapters: [^,]+, )?words: ([\d.,]*\d)([km]?)/i);
        var unit = main === null || main === void 0 ? void 0 : main[6].toLowerCase();
        var cast = text.indexOf('|') === -1 ? '' : text.replace(/^.*\|/, '');
        var names = function (part) {
            return list(part.replace(/[[\]]/g, ',')).filter(function (name) { return !/^complete$/i.test(name); });
        };
        return {
            known: !!main,
            fandom: (main === null || main === void 0 ? void 0 : main[1]) || '',
            rating: (main === null || main === void 0 ? void 0 : main[2].toUpperCase()) || '',
            language: (main === null || main === void 0 ? void 0 : main[3].trim()) || '',
            genres: ((main === null || main === void 0 ? void 0 : main[4]) || 'General').split(' & ').map(function (genre) { return genre.trim(); }),
            words: Number(((main === null || main === void 0 ? void 0 : main[5]) || '0').replace(/,/g, '')) *
                (unit === 'k' ? 1000 : unit === 'm' ? 1000000 : 1),
            published: times.length ? Math.min.apply(Math, times) : 0,
            updated: times.length ? Math.max.apply(Math, times) : 0,
            characters: names(cast),
            pairings: (cast.match(/\[[^\]]*\]/g) || []).map(names),
        };
    };
    /**
     * One page of a list. The site ignores some filters it shows, so `keep` does
     * their work, reading on when a page has no match. `ended` tells that no later
     * story can match, in a list sorted by date.
     */
    FanFictionNetPlugin.prototype.listed = function (key, pageNo, load, keep, ended) {
        return __awaiter(this, void 0, void 0, function () {
            var _a, starts, firsts, sitePage, novels, read, rows, _b, first;
            return __generator(this, function (_c) {
                switch (_c.label) {
                    case 0:
                        if (pageNo === 1 || this.listing.key !== key) {
                            this.listing = { key: key, starts: {}, firsts: {} };
                        }
                        _a = this.listing, starts = _a.starts, firsts = _a.firsts;
                        sitePage = pageNo in starts ? starts[pageNo] : pageNo;
                        // 0 marks the end.
                        if (!sitePage)
                            return [2 /*return*/, []];
                        novels = [];
                        read = 0;
                        _c.label = 1;
                    case 1:
                        if (!(read < PAGES_PER_LIST && sitePage)) return [3 /*break*/, 4];
                        _b = this.rows;
                        return [4 /*yield*/, load(sitePage)];
                    case 2:
                        rows = _b.apply(this, [_c.sent()]);
                        first = rows.length ? rows[0].novel.path : '';
                        firsts[sitePage] = first;
                        // The site answers a page past the last one with that one.
                        if (!first || firsts[sitePage - 1] === first) {
                            sitePage = 0;
                            return [3 /*break*/, 4];
                        }
                        novels = rows.filter(function (row) { return !keep || keep(row); }).map(function (row) { return row.novel; });
                        sitePage = ended && rows.some(ended) ? 0 : sitePage + 1;
                        if (novels.length || !keep)
                            return [3 /*break*/, 4];
                        _c.label = 3;
                    case 3:
                        read++;
                        return [3 /*break*/, 1];
                    case 4:
                        starts[pageNo + 1] = novels.length ? sitePage : 0;
                        return [2 /*return*/, novels];
                }
            });
        });
    };
    /** The path in a fandom's address, if this is one. */
    FanFictionNetPlugin.prototype.fandomPath = function (input) {
        var path = input
            .trim()
            .replace(/^https?:\/\/(?:www\.|m\.)?fanfiction\.net/i, '')
            .replace(/[?#].*$/, '')
            .replace(/^\/+|\/+$/g, '');
        return FANDOM_SECTIONS.test(path) || CROSSOVERS.test(path)
            ? path
            : undefined;
    };
    FanFictionNetPlugin.prototype.bigFandoms = function (asked, section) {
        if (section === void 0) { section = ''; }
        var wanted = plain(asked);
        var found = [];
        if (!wanted)
            return [];
        Object.keys(FANDOMS).forEach(function (key) {
            if (section && section !== key)
                return;
            FANDOMS[key].split(' ').forEach(function (slug) {
                var at = plain(decodeURIComponent(slug)).indexOf(wanted);
                if (at === -1)
                    return;
                var same = plain(decodeURIComponent(slug)) === wanted;
                found.push({ path: "".concat(key, "/").concat(slug), rank: same ? 0 : at ? 2 : 1 });
            });
        });
        return [0, 1, 2].reduce(function (paths, rank) {
            return paths.concat(found.filter(function (item) { return item.rank === rank; }).map(function (item) { return item.path; }));
        }, []);
    };
    /** Finds the fandom that was typed, by its address or by its name. */
    FanFictionNetPlugin.prototype.findFandom = function (input, section) {
        return __awaiter(this, void 0, void 0, function () {
            var asked, path, wanted, big, isSame, letter, $, found, match;
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        asked = input.trim();
                        if (!asked)
                            return [2 /*return*/, ''];
                        path = this.fandomPath(asked);
                        if (path)
                            return [2 /*return*/, path];
                        wanted = plain(asked);
                        big = this.bigFandoms(asked, section);
                        isSame = function (item) {
                            return plain(decodeURIComponent(item.replace(/^.*\//, ''))) === wanted;
                        };
                        if (big.length && (isSame(big[0]) || !section))
                            return [2 /*return*/, big[0]];
                        if (!section) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                                message: "\"".concat(asked, "\" is not one of the biggest fandoms. Choose its section too (such as Books or Anime and manga), or paste the address of its page."),
                            });
                        }
                        letter = asked.replace(/^the\s+/i, '')[0].toLowerCase();
                        return [4 /*yield*/, this.page("".concat(this.site).concat(section, "/").concat(/[a-z]/.test(letter) ? "?l=".concat(letter) : ''))];
                    case 1:
                        $ = _a.sent();
                        found = [];
                        $(PAGE_READY)
                            .find("a[href*=\"/".concat(section, "/\"]"))
                            .each(function (_, el) {
                            var link = _this.fandomPath($(el).attr('href') || '');
                            var name = plain($(el).text());
                            if (link && name)
                                found.push({ path: link, name: name });
                        });
                        match = found.find(function (item) { return item.name === wanted; }) ||
                            found.find(function (item) { return item.name.indexOf(wanted) === 0; }) ||
                            found.find(function (item) { return item.name.indexOf(wanted) !== -1; });
                        if (match)
                            return [2 /*return*/, match.path];
                        if (big.length)
                            return [2 /*return*/, big[0]];
                        throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                            message: "FanFiction.net has no \"".concat(asked, "\" under ").concat(SECTIONS[section], ". Try another section, or paste the address of its page."),
                        });
                }
            });
        });
    };
    /** Remembers the numbers a fandom's own page has for its characters. */
    FanFictionNetPlugin.prototype.readForm = function (fandom, $) {
        var _a, _b, _c;
        var options = function (name) {
            return $("select[name=\"".concat(name, "\"] option"))
                .map(function (_, el) { return ({
                name: $(el).text().trim(),
                value: $(el).attr('value') || '0',
            }); })
                .toArray()
                .filter(function (option) { return option.value !== '0'; });
        };
        var link = $('a[href*="/crossovers/"]').first().attr('href') || '';
        var id = ((_a = fandom.match(CROSSOVERS)) === null || _a === void 0 ? void 0 : _a[1]) ||
            ((_b = link.match(/\/crossovers\/[^/]+\/(\d+)/)) === null || _b === void 0 ? void 0 : _b[1]) ||
            ((_c = $.html().match(/\bcid1\s*[:=]\s*(\d+)/)) === null || _c === void 0 ? void 0 : _c[1]) ||
            '';
        var form = { id: id, characters: options('c1'), worlds: options('v1') };
        if (id || form.characters.length)
            this.forms[fandom] = form;
    };
    FanFictionNetPlugin.prototype.form = function (fandom) {
        return __awaiter(this, void 0, void 0, function () {
            var $, form;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!!this.forms[fandom]) return [3 /*break*/, 2];
                        return [4 /*yield*/, this.page("".concat(this.site).concat(fandom, "/?&srt=4&r=10"))];
                    case 1:
                        $ = _a.sent();
                        this.readForm(fandom, $);
                        _a.label = 2;
                    case 2:
                        form = this.forms[fandom];
                        if (!form) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                                message: "FanFiction.net shows no filters for ".concat(fandom, "."),
                            });
                        }
                        return [2 /*return*/, form];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.pick = function (kind, asked, options) {
        var exact = options.find(function (option) { return plain(option.name) === plain(asked); });
        var close = options
            .filter(function (option) { return sameCharacter(asked, option.name); })
            .sort(function (a, b) { return words(a.name).length - words(b.name).length; })[0];
        var option = exact || close;
        if (option)
            return option.value;
        var some = options.slice(0, 3).map(function (item) { return item.name; });
        throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
            message: "This fandom has no ".concat(kind, " \"").concat(asked, "\".").concat(some.length ? " The site writes them like ".concat(some.join(', '), ".") : ''),
        });
    };
    /** What the filters ask of a story, except what `done` already asked for. */
    FanFictionNetPlugin.prototype.keep = function (chosen, done) {
        var tests = {
            rating: !!RATINGS[chosen.rating] &&
                (function (row) { return RATINGS[chosen.rating].indexOf(row.rating) !== -1; }),
            language: !!chosen.language &&
                (function (row) { return LANGUAGES[row.language] === chosen.language; }),
            status: !!chosen.status && (function (row) { return row.complete === (chosen.status === '2'); }),
            length: !!chosen.length &&
                (function (row) {
                    var _a, _b;
                    return row.words >= (((_a = chosen.length) === null || _a === void 0 ? void 0 : _a.min) || 0) &&
                        row.words < (((_b = chosen.length) === null || _b === void 0 ? void 0 : _b.max) || Infinity);
                }),
            genre: !!chosen.genre &&
                (function (row) { return row.genres.some(function (name) { return GENRES[name] === chosen.genre; }); }),
            genre2: !!chosen.genre2 &&
                (function (row) { return row.genres.some(function (name) { return GENRES[name] === chosen.genre2; }); }),
            noGenre: !!chosen.noGenre &&
                (function (row) { return !row.genres.some(function (name) { return GENRES[name] === chosen.noGenre; }); }),
            characters: !!chosen.characters.length &&
                (function (row) {
                    var has = function (names) {
                        return chosen.characters.every(function (asked) {
                            return names.some(function (name) { return sameCharacter(asked, name); });
                        });
                    };
                    return chosen.pairing ? row.pairings.some(has) : has(row.characters);
                }),
            noCharacters: !!chosen.noCharacters.length &&
                (function (row) {
                    return !chosen.noCharacters.some(function (asked) {
                        return row.characters.some(function (name) { return sameCharacter(asked, name); });
                    });
                }),
            time: !!chosen.since && (function (row) { return row[chosen.date] >= chosen.since; }),
        };
        var used = Object.keys(tests)
            .filter(function (name) { return done.indexOf(name) === -1; })
            .map(function (name) { return tests[name]; })
            .filter(function (test) { return !!test; });
        if (!used.length)
            return undefined;
        return function (row) { return !row.known || used.every(function (test) { return test(row); }); };
    };
    FanFictionNetPlugin.prototype.popularNovels = function (pageNo_1, _a) {
        return __awaiter(this, arguments, void 0, function (pageNo, _b) {
            var value, time, days, chosen, byDate, ended, sort, title, author, crossovers, fandom, inFandom, keep_1, extra_1, add, done, id, _c, keep_2, keep_3, _d;
            var _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w;
            var showLatestNovels = _b.showLatestNovels, filters = _b.filters;
            return __generator(this, function (_x) {
                switch (_x.label) {
                    case 0:
                        value = function (name) { var _a; return ((_a = filters === null || filters === void 0 ? void 0 : filters[name]) === null || _a === void 0 ? void 0 : _a.value) || ''; };
                        time = ((_e = filters === null || filters === void 0 ? void 0 : filters.time) === null || _e === void 0 ? void 0 : _e.value) || '';
                        days = DAYS[Number(time) % 10];
                        chosen = {
                            rating: value('rating'),
                            language: value('language'),
                            status: value('status'),
                            genre: value('genre'),
                            genre2: value('genre2'),
                            noGenre: value('noGenre'),
                            length: LENGTHS[((_f = filters === null || filters === void 0 ? void 0 : filters.length) === null || _f === void 0 ? void 0 : _f.value) || ''],
                            characters: list((_g = filters === null || filters === void 0 ? void 0 : filters.characters) === null || _g === void 0 ? void 0 : _g.value),
                            noCharacters: list((_h = filters === null || filters === void 0 ? void 0 : filters.noCharacters) === null || _h === void 0 ? void 0 : _h.value),
                            pairing: !!((_j = filters === null || filters === void 0 ? void 0 : filters.pairing) === null || _j === void 0 ? void 0 : _j.value),
                            date: Number(time) > 10 ? 'published' : 'updated',
                            since: days ? Math.floor(Date.now() / 1000) - days * 86400 : 0,
                        };
                        byDate = chosen.date === 'updated' ? '1' : '2';
                        ended = chosen.since
                            ? function (row) {
                                return row.known && row[chosen.date] > 0 && row[chosen.date] < chosen.since;
                            }
                            : undefined;
                        sort = days
                            ? byDate
                            : showLatestNovels
                                ? '1'
                                : ((_k = filters === null || filters === void 0 ? void 0 : filters.sort) === null || _k === void 0 ? void 0 : _k.value) || '4';
                        title = ((_m = (_l = filters === null || filters === void 0 ? void 0 : filters.title) === null || _l === void 0 ? void 0 : _l.value) === null || _m === void 0 ? void 0 : _m.trim()) || '';
                        author = ((_p = (_o = filters === null || filters === void 0 ? void 0 : filters.author) === null || _o === void 0 ? void 0 : _o.value) === null || _p === void 0 ? void 0 : _p.trim()) || '';
                        crossovers = ((_q = filters === null || filters === void 0 ? void 0 : filters.crossovers) === null || _q === void 0 ? void 0 : _q.value) || '';
                        return [4 /*yield*/, this.findFandom(((_r = filters === null || filters === void 0 ? void 0 : filters.fandom) === null || _r === void 0 ? void 0 : _r.value) || '', ((_s = filters === null || filters === void 0 ? void 0 : filters.section) === null || _s === void 0 ? void 0 : _s.value) || '')];
                    case 1:
                        fandom = _x.sent();
                        inFandom = fandom
                            ? function (row) {
                                return !row.fandom ||
                                    plain(row.fandom).indexOf(plain(decodeURIComponent(fandom.replace(CROSSOVERS_END, '').replace(/^.*\//, '')))) !== -1;
                            }
                            : undefined;
                        if (author) {
                            keep_1 = this.keep(chosen, []);
                            return [2 /*return*/, this.byAuthor(author, title, pageNo, function (row) { return (!keep_1 || keep_1(row)) && (!inFandom || inFandom(row)); })];
                        }
                        if (!title) return [3 /*break*/, 5];
                        extra_1 = '';
                        add = function (name, param) {
                            if (param)
                                extra_1 += "&".concat(name, "=").concat(param);
                        };
                        done = ['rating', 'language', 'status', 'genre'];
                        if (!fandom) return [3 /*break*/, 3];
                        return [4 /*yield*/, this.form(fandom)];
                    case 2:
                        _c = (_x.sent()).id;
                        return [3 /*break*/, 4];
                    case 3:
                        _c = '';
                        _x.label = 4;
                    case 4:
                        id = _c;
                        add('categoryid', id);
                        keep_2 = this.keep(chosen, done);
                        if (chosen.rating !== '10')
                            add('censorid', chosen.rating);
                        add('languageid', chosen.language);
                        add('statusid', chosen.status);
                        add('genreid', chosen.genre);
                        add('words', (_t = chosen.length) === null || _t === void 0 ? void 0 : _t.words);
                        add('formatid', crossovers || (CROSSOVERS.test(fandom) ? '1' : ''));
                        add('sort', { 1: 'dateupdate', 2: 'datesubmit' }[sort]);
                        return [2 /*return*/, this.byTitle(title, pageNo, extra_1, ((_u = filters === null || filters === void 0 ? void 0 : filters.match) === null || _u === void 0 ? void 0 : _u.value) || 'title', 
                            // Without the fandom's number, the rows themselves tell.
                            inFandom && !id ? function (row) { return (!keep_2 || keep_2(row)) && inFandom(row); } : keep_2, ended)];
                    case 5:
                        if (!!fandom) return [3 /*break*/, 7];
                        // Without a fandom the site only offers "Just In", which is one page.
                        if (pageNo > 1)
                            return [2 /*return*/, []];
                        keep_3 = this.keep(chosen, []);
                        _d = this.rows;
                        return [4 /*yield*/, this.page("".concat(this.site, "j/0/2/0/"))];
                    case 6: return [2 /*return*/, _d.apply(this, [_x.sent()])
                            .filter(function (row) { return !keep_3 || keep_3(row); })
                            .map(function (row) { return row.novel; })];
                    case 7: return [2 /*return*/, this.byFandom(fandom, pageNo, chosen, sort, {
                            crossovers: crossovers,
                            world: ((_w = (_v = filters === null || filters === void 0 ? void 0 : filters.world) === null || _v === void 0 ? void 0 : _v.value) === null || _w === void 0 ? void 0 : _w.trim()) || '',
                            time: time,
                            ended: ended,
                        })];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.byFandom = function (fandom, pageNo, chosen, sort, more) {
        return __awaiter(this, void 0, void 0, function () {
            var path, id, query, add, done, form_1, address;
            var _this = this;
            var _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        path = fandom;
                        if (!(more.crossovers === '1' && !CROSSOVERS.test(fandom))) return [3 /*break*/, 2];
                        return [4 /*yield*/, this.form(fandom)];
                    case 1:
                        id = (_b.sent()).id;
                        if (!id) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                                message: 'FanFiction.net lists no crossovers for this fandom.',
                            });
                        }
                        path = "".concat(fandom.replace(/^.*\//, ''), "-Crossovers/").concat(id, "/0");
                        _b.label = 2;
                    case 2:
                        query = "srt=".concat(sort, "&r=").concat(chosen.rating || '10');
                        add = function (name, param) {
                            if (param)
                                query += "&".concat(name, "=").concat(param);
                        };
                        add('g1', chosen.genre);
                        add('g2', chosen.genre2);
                        add('_g1', chosen.noGenre);
                        add('lan', chosen.language);
                        add('len', (_a = chosen.length) === null || _a === void 0 ? void 0 : _a.len);
                        add('t', more.time);
                        add('s', chosen.status);
                        done = ['rating', 'language', 'status', 'genre', 'genre2'];
                        if (chosen.length && !chosen.length.partly) {
                            done.push('length');
                        }
                        if (!(chosen.characters.length || more.world)) return [3 /*break*/, 4];
                        return [4 /*yield*/, this.form(path)];
                    case 3:
                        form_1 = _b.sent();
                        chosen.characters.slice(0, 4).forEach(function (name, index) {
                            add("c".concat(index + 1), _this.pick('character', name, form_1.characters));
                        });
                        if (more.world)
                            add('v1', this.pick('world', more.world, form_1.worlds));
                        if (chosen.pairing && chosen.characters.length > 1)
                            add('pm', '1');
                        if (chosen.characters.length <= 4)
                            done.push('characters');
                        _b.label = 4;
                    case 4:
                        address = "".concat(path, "/?").concat(query);
                        return [2 /*return*/, this.listed(address, pageNo, function (sitePage) { return __awaiter(_this, void 0, void 0, function () {
                                var $;
                                return __generator(this, function (_a) {
                                    switch (_a.label) {
                                        case 0: return [4 /*yield*/, this.page("".concat(this.site).concat(address, "&p=").concat(sitePage))];
                                        case 1:
                                            $ = _a.sent();
                                            this.readForm(path, $);
                                            return [2 /*return*/, $];
                                    }
                                });
                            }); }, this.keep(chosen, done), more.ended)];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.search = function (type_1, keywords_1, pageNo_1) {
        return __awaiter(this, arguments, void 0, function (type, keywords, pageNo, match, extra) {
            var where;
            if (match === void 0) { match = 'title'; }
            if (extra === void 0) { extra = ''; }
            return __generator(this, function (_a) {
                where = type === 'story' ? "&match=".concat(match) : '';
                return [2 /*return*/, this.page("".concat(this.site, "search/?ready=1&keywords=").concat(encodeURIComponent(keywords), "&type=").concat(type).concat(where).concat(extra, "&ppage=").concat(pageNo))];
            });
        });
    };
    FanFictionNetPlugin.prototype.byTitle = function (title_1, pageNo_1) {
        return __awaiter(this, arguments, void 0, function (title, pageNo, extra, match, keep, ended) {
            var _this = this;
            if (extra === void 0) { extra = ''; }
            if (match === void 0) { match = 'title'; }
            return __generator(this, function (_a) {
                return [2 /*return*/, this.listed("".concat(match, " ").concat(title, " ").concat(extra), pageNo, function (sitePage) { return _this.search('story', title, sitePage, match, extra); }, keep, ended)];
            });
        });
    };
    /**
     * The site finds writers, not their stories, so page 1 is the stories of the
     * closest writer, page 2 those of the next one, and so on. When a name is
     * exactly the one asked for, only writers with that name are used.
     */
    FanFictionNetPlugin.prototype.byAuthor = function (author, title, pageNo, keep) {
        return __awaiter(this, void 0, void 0, function () {
            var linkedId, ids, $_1, simple_1, writers_1, exact, id, rows, _a, wanted;
            var _b;
            return __generator(this, function (_c) {
                switch (_c.label) {
                    case 0:
                        linkedId = (_b = author.match(/fanfiction\.net\/u\/(\d+)/i)) === null || _b === void 0 ? void 0 : _b[1];
                        ids = linkedId ? [linkedId] : [];
                        if (!!linkedId) return [3 /*break*/, 2];
                        return [4 /*yield*/, this.search('writer', author, 1)];
                    case 1:
                        $_1 = _c.sent();
                        simple_1 = function (name) {
                            return name.toLowerCase().replace(/[\s._'-]+/g, '');
                        };
                        writers_1 = [];
                        $_1(PAGE_READY)
                            .find('a[href*="/u/"]')
                            .each(function (_, link) {
                            var _a;
                            var match = (_a = $_1(link)
                                .attr('href')) === null || _a === void 0 ? void 0 : _a.match(/\/u\/(\d+)(?:\/([^/?#]+))?/);
                            if (!match || writers_1.some(function (writer) { return writer.id === match[1]; }))
                                return;
                            // The link's text may hold more than the name; its address does not.
                            var names = [$_1(link).text(), match[2] || ''].map(simple_1);
                            writers_1.push({
                                id: match[1],
                                exact: names.indexOf(simple_1(author)) !== -1,
                            });
                        });
                        exact = writers_1.filter(function (writer) { return writer.exact; });
                        ids = (exact.length ? exact : writers_1).map(function (writer) { return writer.id; });
                        _c.label = 2;
                    case 2:
                        id = ids[pageNo - 1];
                        if (!id)
                            return [2 /*return*/, []];
                        _a = this.rows;
                        return [4 /*yield*/, this.page("".concat(this.site, "u/").concat(id, "/?a=s"))];
                    case 3:
                        rows = _a.apply(this, [_c.sent()]);
                        wanted = title.toLowerCase();
                        return [2 /*return*/, rows
                                .filter(function (row) { return row.novel.name.toLowerCase().indexOf(wanted) !== -1; })
                                .filter(function (row) { return !keep || keep(row); })
                                .map(function (row) { return row.novel; })];
                }
            });
        });
    };
    /** Suggests fandoms while one is typed, without loading anything. */
    FanFictionNetPlugin.prototype.getFilterSuggestions = function (filterKey, query) {
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                if (filterKey !== 'fandom')
                    return [2 /*return*/, []];
                return [2 /*return*/, this.bigFandoms(query).map(function (path) {
                        var _a = path.split('/'), section = _a[0], slug = _a[1];
                        var name = decodeURIComponent(slug).replace(/-/g, ' ');
                        return { label: "".concat(name, " (").concat(SECTIONS[section], ")"), value: path };
                    })];
            });
        });
    };
    /** Looks for titles; `author: name` looks for a writer's stories instead. */
    FanFictionNetPlugin.prototype.searchNovels = function (searchTerm, pageNo) {
        return __awaiter(this, void 0, void 0, function () {
            var term, story, path, novel, author;
            var _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        term = searchTerm.trim();
                        story = term.match(/fanfiction\.net\/s\/(\d+)(?:\/\d+)?(?:\/([^/?#\s]+))?/i);
                        if (!story) return [3 /*break*/, 2];
                        if (pageNo > 1)
                            return [2 /*return*/, []];
                        path = "s/".concat(story[1]);
                        // The link names the story, so it can be offered without loading it.
                        if (story[2])
                            return [2 /*return*/, [{ name: story[2].replace(/-+/g, ' '), path: path }]];
                        return [4 /*yield*/, this.parseNovel(path)];
                    case 1:
                        novel = _b.sent();
                        return [2 /*return*/, [{ name: novel.name, path: path }]];
                    case 2:
                        author = (_a = term.match(/^(?:author|by):\s*(.+)$/i)) === null || _a === void 0 ? void 0 : _a[1];
                        if (author || /fanfiction\.net\/u\/\d+/i.test(term)) {
                            return [2 /*return*/, this.byAuthor(author || term, '', pageNo)];
                        }
                        return [2 /*return*/, this.byTitle(term, pageNo)];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.storyPage = function (id, chapter, notFound) {
        return __awaiter(this, void 0, void 0, function () {
            var url, $, missing;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        url = "".concat(this.site, "s/").concat(id, "/").concat(chapter, "/");
                        return [4 /*yield*/, this.page(url)];
                    case 1:
                        $ = _a.sent();
                        if (!$('#storycontent').length) {
                            missing = /story not found|unable to locate story|chapter not found/i.test($(PAGE_READY).text());
                            throw (0, pluginError_1.createPluginError)(missing ? notFound : pluginError_1.PluginError.InvalidResponse, missing ? { status: 404, url: url } : { url: url });
                        }
                        return [2 /*return*/, $];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.parseNovel = function (novelPath) {
        return __awaiter(this, void 0, void 0, function () {
            var id, $, content, heading, details, genres, isGenres, fandoms, complete, novel, count, firstTitle, chapters, number, times, iso;
            var _a, _b;
            return __generator(this, function (_c) {
                switch (_c.label) {
                    case 0:
                        id = this.storyId(novelPath);
                        if (!id) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.NovelNotFound, { url: novelPath });
                        }
                        return [4 /*yield*/, this.storyPage(id, '1', pluginError_1.PluginError.NovelNotFound)];
                    case 1:
                        $ = _c.sent();
                        content = $(PAGE_READY).first();
                        heading = content.find('div[align="center"]').first();
                        details = content.text().replace(/\s+/g, ' ');
                        genres = (((_a = details.match(/Rated: [^,]+, [^,]+, ([^,]+),/)) === null || _a === void 0 ? void 0 : _a[1]) || '')
                            .split(' & ')
                            .map(function (genre) { return genre.trim(); });
                        isGenres = genres.every(function (genre) { return genre in GENRES; });
                        fandoms = content
                            .find('a')
                            .filter(function (_, el) {
                            var href = ($(el).attr('href') || '')
                                .replace(/^https?:\/\/[^/]+/, '')
                                .replace(/^\/+|\/+$/g, '');
                            return FANDOM_SECTIONS.test(href) || /crossovers?\//i.test(href);
                        })
                            .map(function (_, el) { return $(el).text().trim(); })
                            .toArray();
                        complete = /Status: Complete|, complete\b/i.test(details) ||
                            content.find('img[src*="script-attribute-c"]').length > 0;
                        novel = {
                            path: "s/".concat(id),
                            name: heading.find('b').first().text().trim() || 'Untitled',
                            author: heading.find('a[href*="/u/"]').first().text().trim(),
                            summary: this.summaries[id],
                            status: complete ? novelStatus_1.NovelStatus.Completed : novelStatus_1.NovelStatus.Ongoing,
                            genres: __spreadArray(__spreadArray([], fandoms, true), (isGenres ? genres : []), true).filter(Boolean)
                                .join(', '),
                        };
                        count = 1;
                        $('a[href*="/s/"]').each(function (_, el) {
                            var link = ($(el).attr('href') || '').match(/\/s\/(\d+)\/(\d+)/);
                            if (link && link[1] === id)
                                count = Math.max(count, Number(link[2]));
                        });
                        $('select[name="jump"] option').each(function (_, el) {
                            count = Math.max(count, Number($(el).attr('value')) || 0);
                        });
                        firstTitle = (_b = details.match(/ Chapter 1: (.+?)\s*$/)) === null || _b === void 0 ? void 0 : _b[1];
                        chapters = [];
                        for (number = 1; number <= count; number++) {
                            chapters.push({
                                name: number === 1 && firstTitle
                                    ? "Chapter 1: ".concat(firstTitle)
                                    : "Chapter ".concat(number),
                                path: "s/".concat(id, "/").concat(number),
                                chapterNumber: number,
                            });
                        }
                        times = content
                            .find('span[data-xutime]')
                            .map(function (_, el) { return parseInt($(el).attr('data-xutime') || '', 10); })
                            .toArray()
                            .filter(function (time) { return !isNaN(time); });
                        if (times.length) {
                            iso = function (time) { return new Date(time * 1000).toISOString(); };
                            chapters[0].releaseTime = iso(Math.min.apply(Math, times));
                            chapters[count - 1].releaseTime = iso(Math.max.apply(Math, times));
                        }
                        novel.chapters = chapters;
                        return [2 /*return*/, novel];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.parseChapter = function (chapterPath) {
        return __awaiter(this, void 0, void 0, function () {
            var id, number, $, text;
            var _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        id = this.storyId(chapterPath);
                        number = (_a = chapterPath.match(/s\/\d+\/(\d+)/)) === null || _a === void 0 ? void 0 : _a[1];
                        if (!id || !number) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.ChapterNotFound, {
                                url: chapterPath,
                            });
                        }
                        return [4 /*yield*/, this.storyPage(id, number, pluginError_1.PluginError.ChapterNotFound)];
                    case 1:
                        $ = _b.sent();
                        text = $('#storycontent').first();
                        text
                            .find('script, style, ins, iframe, .google-auto-placed, .adsbygoogle')
                            .remove();
                        if (!text.text().trim() && !text.find('img').length) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.EmptyContent);
                        }
                        return [2 /*return*/, text.html() || ''];
                }
            });
        });
    };
    return FanFictionNetPlugin;
}());
exports.default = new FanFictionNetPlugin();
