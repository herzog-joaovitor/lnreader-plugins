"use strict";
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
 * fanfiction.net: a page is asked for directly first, which is quick. Cloudflare
 * may refuse that, and then the app's hidden WebView reads it
 * (`fetchViaWebview`): slower, because it waits for the page's ads as well. A
 * check that needs the person is reported as `Captcha`, for them to pass in the
 * WebView; the plugin never tries to.
 *
 * Paths: `s/<id>` for a story and `s/<id>/<n>` for a chapter. The site adds a
 * title slug to its links, which changes when a story is renamed, so it is
 * left out. A story has no page of its own: chapter 1 carries its details.
 */
var DIRECT_TIMEOUT_MS = 8000;
var WEBVIEW_TIMEOUT_MS = 60000;
/** How long to go straight to the WebView after a direct request is refused. */
var DIRECT_RETRY_MS = 10 * 60 * 1000;
/** Opening a story asks for the same page as its first chapter. */
var RECENT_PAGE_MS = 2 * 60 * 1000;
var RECENT_PAGES = 4;
var PAGE_READY = '#content_wrapper_inner';
var GENRES = [
    'Adventure',
    'Angst',
    'Crime',
    'Drama',
    'Family',
    'Fantasy',
    'Friendship',
    'General',
    'Horror',
    'Humor',
    'Hurt/Comfort',
    'Mystery',
    'Parody',
    'Poetry',
    'Romance',
    'Sci-Fi',
    'Spiritual',
    'Supernatural',
    'Suspense',
    'Tragedy',
    'Western',
];
var FANDOM_SECTIONS = /^(?:anime|book|cartoon|comic|game|misc|movie|play|tv)\/[^/]+$/;
var FanFictionNetPlugin = /** @class */ (function () {
    function FanFictionNetPlugin() {
        var _this = this;
        this.id = 'fanfictionnet';
        this.name = 'FanFiction.net';
        this.icon = 'src/en/fanfictionnet/icon.png';
        this.site = 'https://www.fanfiction.net/';
        this.version = '1.1.0';
        this.directBlockedUntil = 0;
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
            author: {
                label: 'Author',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
            fandom: {
                label: 'Or browse a fandom, as in its address (book/Harry-Potter)',
                value: '',
                type: filterInputs_1.FilterTypes.TextInput,
            },
            sort: {
                label: 'Sort by (needs a fandom)',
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
            rating: {
                label: 'Rating (needs a fandom)',
                value: '10',
                options: [
                    { label: 'All', value: '10' },
                    { label: 'K to T', value: '103' },
                    { label: 'M', value: '4' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
            language: {
                label: 'Language (needs a fandom)',
                value: '',
                options: [
                    { label: 'All', value: '' },
                    { label: 'English', value: '1' },
                    { label: 'Spanish', value: '2' },
                    { label: 'Portuguese', value: '8' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
            status: {
                label: 'Status (needs a fandom)',
                value: '',
                options: [
                    { label: 'All', value: '' },
                    { label: 'In progress', value: '1' },
                    { label: 'Complete', value: '2' },
                ],
                type: filterInputs_1.FilterTypes.Picker,
            },
        };
    }
    /** The page's HTML, or undefined when the site does not give it directly. */
    FanFictionNetPlugin.prototype.directHtml = function (url) {
        return __awaiter(this, void 0, void 0, function () {
            var timer, html, _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        if (Date.now() < this.directBlockedUntil)
                            return [2 /*return*/, undefined];
                        _b.label = 1;
                    case 1:
                        _b.trys.push([1, 3, 4, 5]);
                        return [4 /*yield*/, Promise.race([
                                (0, fetch_1.fetchApi)(url).then(function (res) { return (res.ok ? res.text() : ''); }),
                                new Promise(function (resolve) {
                                    timer = setTimeout(function () { return resolve(''); }, DIRECT_TIMEOUT_MS);
                                }),
                            ])];
                    case 2:
                        html = _b.sent();
                        if (html && (0, cheerio_1.load)(html)(PAGE_READY).length)
                            return [2 /*return*/, html];
                        return [3 /*break*/, 5];
                    case 3:
                        _a = _b.sent();
                        return [3 /*break*/, 5];
                    case 4:
                        if (timer !== undefined)
                            clearTimeout(timer);
                        return [7 /*endfinally*/];
                    case 5:
                        this.directBlockedUntil = Date.now() + DIRECT_RETRY_MS;
                        return [2 /*return*/, undefined];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.webviewHtml = function (url) {
        return __awaiter(this, void 0, void 0, function () {
            var html, res, _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        if (typeof fetch_1.fetchViaWebview !== 'function') {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.Captcha, { status: 403, url: url });
                        }
                        _b.label = 1;
                    case 1:
                        _b.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, (0, fetch_1.fetchViaWebview)(url, {
                                waitForSelector: PAGE_READY,
                                timeoutMs: WEBVIEW_TIMEOUT_MS,
                                settleMs: 0,
                            })];
                    case 2:
                        res = _b.sent();
                        html = res.html;
                        return [3 /*break*/, 4];
                    case 3:
                        _a = _b.sent();
                        throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.NetworkError, {
                            message: 'FanFiction.net took too long to answer. Try again, or open it in the WebView.',
                            url: url,
                        });
                    case 4:
                        (0, pluginError_1.assertNoChallenge)(html, url, url);
                        if (!(0, cheerio_1.load)(html)(PAGE_READY).length) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.Captcha, { status: 403, url: url });
                        }
                        return [2 /*return*/, html];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.page = function (url) {
        return __awaiter(this, void 0, void 0, function () {
            var now, recent, html, _a;
            var _b;
            return __generator(this, function (_c) {
                switch (_c.label) {
                    case 0:
                        now = Date.now();
                        this.recentPages = this.recentPages.filter(function (page) { return now - page.time < RECENT_PAGE_MS; });
                        recent = this.recentPages.find(function (page) { return page.url === url; });
                        if (recent)
                            return [2 /*return*/, (0, cheerio_1.load)(recent.html)];
                        return [4 /*yield*/, this.directHtml(url)];
                    case 1:
                        if (!((_b = (_c.sent())) !== null && _b !== void 0)) return [3 /*break*/, 2];
                        _a = _b;
                        return [3 /*break*/, 4];
                    case 2: return [4 /*yield*/, this.webviewHtml(url)];
                    case 3:
                        _a = (_c.sent());
                        _c.label = 4;
                    case 4:
                        html = _a;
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
    FanFictionNetPlugin.prototype.absolute = function (src) {
        return src ? new URL(src, this.site).toString() : undefined;
    };
    FanFictionNetPlugin.prototype.stories = function ($, rows) {
        var _this = this;
        if (rows === void 0) { rows = '.z-list'; }
        var novels = [];
        var seen = new Set();
        $(rows).each(function (_, item) {
            var link = $(item).find('a.stitle').first();
            var id = _this.storyId(link.attr('href'));
            var name = link.text().trim();
            if (!id || !name || seen.has(id))
                return;
            seen.add(id);
            novels.push({
                name: name,
                path: "s/".concat(id),
                // `src` is a placeholder until the image is scrolled into view.
                cover: _this.absolute($(item).find('img.cimage').first().attr('data-original')),
            });
        });
        return novels;
    };
    /** Accepts `book/Harry-Potter` or the whole address of a fandom's page. */
    FanFictionNetPlugin.prototype.fandomPath = function (input) {
        var path = input
            .trim()
            .replace(/^https?:\/\/(?:www\.|m\.)?fanfiction\.net/i, '')
            .replace(/[?#].*$/, '')
            .replace(/^\/+|\/+$/g, '');
        if (path && !FANDOM_SECTIONS.test(path)) {
            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.InvalidResponse, {
                message: 'Write the fandom the way its address does, such as book/Harry-Potter or anime/Naruto.',
            });
        }
        return path;
    };
    FanFictionNetPlugin.prototype.popularNovels = function (pageNo_1, _a) {
        return __awaiter(this, arguments, void 0, function (pageNo, _b) {
            var title, author, fandom, _c, params, _d;
            var _e, _f, _g, _h, _j, _k, _l, _m, _o;
            var showLatestNovels = _b.showLatestNovels, filters = _b.filters;
            return __generator(this, function (_p) {
                switch (_p.label) {
                    case 0:
                        title = ((_f = (_e = filters === null || filters === void 0 ? void 0 : filters.title) === null || _e === void 0 ? void 0 : _e.value) === null || _f === void 0 ? void 0 : _f.trim()) || '';
                        author = ((_h = (_g = filters === null || filters === void 0 ? void 0 : filters.author) === null || _g === void 0 ? void 0 : _g.value) === null || _h === void 0 ? void 0 : _h.trim()) || '';
                        if (author)
                            return [2 /*return*/, this.byAuthor(author, title, pageNo)];
                        if (title)
                            return [2 /*return*/, this.byTitle(title, pageNo)];
                        fandom = this.fandomPath(((_j = filters === null || filters === void 0 ? void 0 : filters.fandom) === null || _j === void 0 ? void 0 : _j.value) || '');
                        if (!!fandom) return [3 /*break*/, 2];
                        // Without a fandom the site only offers "Just In", which is one page.
                        if (pageNo > 1)
                            return [2 /*return*/, []];
                        _c = this.stories;
                        return [4 /*yield*/, this.page("".concat(this.site, "j/0/2/0/"))];
                    case 1: return [2 /*return*/, _c.apply(this, [_p.sent()])];
                    case 2:
                        params = new URLSearchParams();
                        params.set('srt', showLatestNovels ? '1' : ((_k = filters === null || filters === void 0 ? void 0 : filters.sort) === null || _k === void 0 ? void 0 : _k.value) || '4');
                        params.set('r', ((_l = filters === null || filters === void 0 ? void 0 : filters.rating) === null || _l === void 0 ? void 0 : _l.value) || '10');
                        if ((_m = filters === null || filters === void 0 ? void 0 : filters.language) === null || _m === void 0 ? void 0 : _m.value)
                            params.set('lan', filters.language.value);
                        if ((_o = filters === null || filters === void 0 ? void 0 : filters.status) === null || _o === void 0 ? void 0 : _o.value)
                            params.set('s', filters.status.value);
                        params.set('p', String(pageNo));
                        _d = this.stories;
                        return [4 /*yield*/, this.page("".concat(this.site).concat(fandom, "/?").concat(params.toString()))];
                    case 3: return [2 /*return*/, _d.apply(this, [_p.sent()])];
                }
            });
        });
    };
    FanFictionNetPlugin.prototype.search = function (type, keywords, pageNo) {
        return __awaiter(this, void 0, void 0, function () {
            var match;
            return __generator(this, function (_a) {
                match = type === 'story' ? '&match=title' : '';
                return [2 /*return*/, this.page("".concat(this.site, "search/?ready=1&keywords=").concat(encodeURIComponent(keywords), "&type=").concat(type).concat(match, "&ppage=").concat(pageNo))];
            });
        });
    };
    FanFictionNetPlugin.prototype.byTitle = function (title, pageNo) {
        return __awaiter(this, void 0, void 0, function () {
            var _a;
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        _a = this.stories;
                        return [4 /*yield*/, this.search('story', title, pageNo)];
                    case 1: return [2 /*return*/, _a.apply(this, [_b.sent()])];
                }
            });
        });
    };
    /**
     * The site finds writers, not their stories, so page 1 is the stories of the
     * closest writer, page 2 those of the next one, and so on. When a name is
     * exactly the one asked for, only writers with that name are used.
     */
    FanFictionNetPlugin.prototype.byAuthor = function (author, title, pageNo) {
        return __awaiter(this, void 0, void 0, function () {
            var linkedId, ids, $_1, simple_1, writers_1, exact, id, novels, _a, wanted;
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
                        _a = this.stories;
                        return [4 /*yield*/, this.page("".concat(this.site, "u/").concat(id, "/"))];
                    case 3:
                        novels = _a.apply(this, [_c.sent(), '.z-list.mystories']);
                        wanted = title.toLowerCase();
                        return [2 /*return*/, novels.filter(function (novel) { return novel.name.toLowerCase().indexOf(wanted) !== -1; })];
                }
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
                        return [2 /*return*/, [{ name: novel.name, path: path, cover: novel.cover }]];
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
                        if (!$('#storytext').length) {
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
            var id, $, profile, details, parts, isGenres, genres, fandom, novel, options, chapters, times, iso;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        id = this.storyId(novelPath);
                        if (!id) {
                            throw (0, pluginError_1.createPluginError)(pluginError_1.PluginError.NovelNotFound, { url: novelPath });
                        }
                        return [4 /*yield*/, this.storyPage(id, '1', pluginError_1.PluginError.NovelNotFound)];
                    case 1:
                        $ = _a.sent();
                        profile = $('#profile_top');
                        details = profile.find('span.xgray').first();
                        parts = details
                            .text()
                            .split(/\s+-\s+/)
                            .map(function (part) { return part.trim(); });
                        isGenres = function (part) {
                            return part
                                .replace('Hurt/Comfort', 'Hurt-Comfort')
                                .split('/')
                                .every(function (genre) {
                                return GENRES.indexOf(genre.replace('Hurt-Comfort', 'Hurt/Comfort')) !==
                                    -1;
                            });
                        };
                        genres = parts[2] && isGenres(parts[2]) ? parts[2] : '';
                        fandom = $('#pre_story_links a').last().text().trim();
                        novel = {
                            path: "s/".concat(id),
                            name: profile.find('b.xcontrast_txt').first().text().trim() || 'Untitled',
                            author: profile.find('a[href*="/u/"]').first().text().trim(),
                            cover: this.absolute(profile.find('img.cimage').first().attr('data-original') ||
                                $('img.lazy.cimage').first().attr('data-original')),
                            summary: profile.find('div.xcontrast_txt').first().text().trim(),
                            status: parts.some(function (part) { return /^Status:\s*Complete/i.test(part); })
                                ? novelStatus_1.NovelStatus.Completed
                                : novelStatus_1.NovelStatus.Ongoing,
                            genres: __spreadArray([
                                fandom
                            ], genres
                                .replace('Hurt/Comfort', 'Hurt-Comfort')
                                .split('/')
                                .map(function (genre) { return genre.replace('Hurt-Comfort', 'Hurt/Comfort'); }), true).filter(Boolean)
                                .join(', '),
                        };
                        options = $('select[name="chapter"]').first().find('option');
                        chapters = [];
                        options.each(function (_, option) {
                            var number = parseInt($(option).attr('value') || '', 10);
                            if (isNaN(number))
                                return;
                            chapters.push({
                                name: $(option).text().trim() || "Chapter ".concat(number),
                                path: "s/".concat(id, "/").concat(number),
                                chapterNumber: number,
                            });
                        });
                        if (!chapters.length) {
                            chapters.push({ name: novel.name, path: "s/".concat(id, "/1"), chapterNumber: 1 });
                        }
                        times = details
                            .find('span[data-xutime]')
                            .map(function (_, el) { return parseInt($(el).attr('data-xutime') || '', 10); })
                            .toArray()
                            .filter(function (time) { return !isNaN(time); });
                        if (times.length) {
                            iso = function (time) { return new Date(time * 1000).toISOString(); };
                            chapters[0].releaseTime = iso(Math.min.apply(Math, times));
                            chapters[chapters.length - 1].releaseTime = iso(Math.max.apply(Math, times));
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
                        text = $('#storytext').first();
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
