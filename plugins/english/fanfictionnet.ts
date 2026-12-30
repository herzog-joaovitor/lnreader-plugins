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
const TYPING_MS = 1500;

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
  book: 'Harry-Potter Twilight Percy-Jackson-and-the-Olympians Lord-of-the-Rings Hunger-Games Warriors Shadowhunter-Chronicles Maximum-Ride Hobbit Chronicles-of-Narnia Phantom-of-the-Opera A-Song-of-Ice-and-Fire Gossip-Girl Outsiders Vampire-Academy Divergent-Trilogy Song-of-the-Lioness Inheritance-Cycle Silmarillion Pride-and-Prejudice Janet-Evanovich Artemis-Fowl Fairy-Tales Animorphs Les-Miserables Gallagher-Girls Sherlock-Holmes Alex-Rider Bible Fifty-Shades-Trilogy Sookie-Stackhouse-Southern-Vampire-Mysteries Clique Vampires Peter-Pan Maze-Runner-Trilogy 39-Clues Redwall Skulduggery-Pleasant-series Ranger-s-Apprentice Discworld Wings-of-Fire Hardy-Boys-Nancy-Drew A-Series-of-Unfortunate-Events Good-Omens Worm Sisters-Grimm Vampire-Diaries Darren-Shan-Saga-Cirque-du-Freak Alice-in-Wonderland Devil-Wears-Prada Mediator Night-World-series Lord-of-the-Flies House-of-Night Darkest-Powers Morganville-Vampires Forgotten-Realms Protector-of-the-Small-Quartet His-Dark-Materials Wheel-of-Time Host Selection-Trilogy Charlie-and-the-Chocolate-Factory Anne-of-Green-Gables-series A-Court-of-Thorns-and-Roses Dresden-Files Gone-with-the-Wind Gone Valdemar-universe Holes Keeper-of-the-Lost-Cities Kane-Chronicles Secret-Circle-series Lunar-Chronicles Princess-Diaries Dragonlance Inkheart-Trilogy 100-Wolf Baby-Sitters-Club Underland-Chronicles Throne-of-Glass-series Fault-in-Our-Stars Dragonriders-of-Pern-series Carmilla Carry-On Coraline Hitchhiker-s-Guide-to-the-Galaxy Gemma-Doyle-Trilogy Lorien-Legacies To-Kill-a-Mockingbird Kingdom-Keepers Phantom-Stallion Goosebumps Charlie-Bone Bartimaeus-Trilogy Bloodlines-series Dr-Seuss-series Bridge-to-Terabithia Immortals 1984 Young-Wizards Giver Hush-Hush Old-Kingdom-Abhorsen-series Charles-Dickens Daughters-of-the-Moon Fablehaven 1-800-Where-R-You New-Jedi-Order Ella-Enchanted Little-Women In-The-Forests-of-the-Night Dark-Tower-series 13-to-Life Deltora-Quest-series Jedi-Apprentice Cherub Leviathan-series Black-Jewels-Trilogy 1632-series 310-series Dalemark-Quartet Dark-Hunter-series Circle-Universe Black-Magician-Trilogy Jane-Eyre Grisha-Trilogy Chronicles-of-Vladimir-Tod Book-Thief Hollows-series Six-of-Crows Vampire-Kisses Private Fangirl Cthulhu-Mythos North-and-South Emma Great-Gatsby Miss-Peregrine-s-Home-for-Peculiar-Children Watership-Down Raven-Cycle Pendragon Sweep 13-1-2 Dollanganger-Saga Robin-Hood Sammy-Keyes Frankenstein Hunchback-of-Notre-Dame Iron-Fey-Series Scarlet-Pimpernel Robert-Langdon-series David-Eddings Uglies Dune Sleepy-Hollow Romeo-and-Juliet Bridget-Jones-Diary d-Artagnan-Romances Trixie-Belden H-I-V-E Blood-And-Chocolate Confessions-of-Georgia-Nicolson Edgar-Allan-Poe Witcher-Wied%C5%BAmin-Andrzej-Sapkowski Thief-Lord Tuck-Everlasting Sisterhood-of-the-Traveling-Pants Fallen-Lauren-Kate Lockwood-Co Mercy-Thompson-series Dark-is-Rising-Sequence Cal-Leandros Finding-Sky Guardians-of-Ga-Hoole Wicked-series American-Girl Secret-Garden Blue-Bloods Everworld Magnus-Chase-and-the-Gods-of-Asgard Beka-Cooper-series Dracula Carpathian-Series Sense-and-Sensibility Diary-of-a-Wimpy-Kid It Guardians-of-Time School-for-Good-and-Evil Red-Queen A-Coming-Evil Left-Behind Orson-Scott-Card Perks-of-Being-a-Wallflower Wicked-Lovely Persuasion Dark-Artifices Pretty-Little-Liars-series Graceling-Realm-series Septimus-Heap',
  anime:
    'Naruto Inuyasha Hetalia Bleach Fairy-Tail Yu-Gi-Oh Dragon-Ball-Z Fullmetal-Alchemist Digimon Sailor-Moon One-Piece Gundam-Wing-AC RWBY Death-Note Katekyo-Hitman-Reborn My-Hero-Academia Attack-on-Titan Card-Captor-Sakura Yu-Yu-Hakusho Kuroko-s-Basketball Prince-of-Tennis Ouran-High-School-Host-Club Black-Butler Beyblade Soul-Eater D-Gray-Man Saint-Seiya Fruits-Basket Ranma Rurouni-Kenshin Detective-Conan-Case-Closed Gakuen-Alice Vampire-Knight Haikyu Shugo-Chara Shaman-King Evangelion Fate-stay-night Code-Geass Durarara Gundam-Seed Hellsing Yu-Gi-Oh-GX Gravitation Hunter-X-Hunter Free-Iwatobi-Swim-Club Tsubasa-Chronicle Saiyuki Inazuma-Eleven-%E3%82%A4%E3%83%8A%E3%82%BA%E3%83%9E%E3%82%A4%E3%83%AC%E3%83%96%E3%83%B3 Weiss-Kreuz High-School-DxD Love-Live-series Tokyo-Mew-Mew Yuri-on-Ice Gintama Slayers Candy-Candy Kyo-kara-Maoh Mysterious-Play Sword-Art-Online Mai-HiME D-N-Angel Yu-Gi-Oh-5D-s Pandora-Hearts Ghost-Hunt Skip-Beat Escaflowne Assassination-Classroom Eyeshield-21 Blue-Exorcist Junj%C5%8D-Romantica Slam-Dunk Trigun Cowboy-Bebop Yami-no-Matsuei Tokyo-Ghoul Metal-Fight-Beyblade Tenchi-Muyo Puella-Magi-Madoka-Magica Bakugan-Battle-Brawlers JoJo-s-Bizarre-Adventure Demon-Slayer-Kimetsu-no-Yaiba Magical-Girl-Lyrical-Nanoha Magi Loveless Spirited-Away Ronin-Warriors Yu-Gi-Oh-ZEXAL Demashitaa-Powerpuff-Girls-Z K X-1999 Maid-Sama xxxHOLiC Bungou-Stray-Dogs Kagerou-Days FAKE Re-Zero Love-Hina Anima Jujutsu-Kaisen Negima-Magister-Negi-Magi Wolf-s-Rain Haruhi-Suzumiya-series Get-Backers Zoids K-ON Rosario-Vampire Magic-Knight-Rayearth Hikaru-no-Go Yu-Gi-Oh-Arc-V hack-SIGN A-Certain-Magical-Index Uta-no-Prince-sama Sekaiichi-Hatsukoi My-Teen-Romantic-Comedy-SNAFU Dragon-Ball-Super La-Corda-D-Oro Seraph-of-the-End Is-It-Wrong-to-Try-to-Pick-Up-Girls-in-a-Dungeon Utena Yona-of-the-Dawn Overlord-%E3%82%AA%E3%83%BC%E3%83%90%E3%83%BC%E3%83%AD%E3%83%BC%E3%83%89 Princess-Tutu One-Punch-Man Seven-Deadly-Sins-%E4%B8%83%E3%81%A4%E3%81%AE%E5%A4%A7%E7%BD%AA Cardfight-Vanguard Blood Dr-Stone Diabolik-Lovers Familiar-of-Zero Ace-of-Diamond 07-Ghost No-6 Finder-Series Mr-Osomatsu Hakuouki Snow-White-with-the-Red-Hair Food-Wars-Shokugeki-no-Souma Pretty-Cure Noragami Samurai-Champloo Lucky-Star Hamtaro Azumanga-Daioh Samurai-Deeper-Kyo Chrono-Crusade Captain-Tsubasa Tiger-Bunny Sengoku-Basara Highschool-of-the-Dead Black-Clover Little-Witch-Academia Akame-ga-Kiru Trinity-Blood Black-Cat Hana-Yori-Dango Howl-s-Moving-Castle Sgt-Frog Flame-of-Recca Witch-Hunter-Robin Angel-Sanctuary Gundam-00 009-1 Robotech-Macross Outlaw-Star Dragon-Ball Zatch-Bell Kill-la-Kill Angel-Beats Black-Lagoon Elfen-Lied Kamichama-Karin Psycho-Pass Count-Cain-God-Child Girls-und-Panzer Pet-Shop-of-Horrors Strawberry-Panic Gundam-UC Maria-sama-ga-Miteru Claymore Dragon-Ball-GT Full-Metal-Panic Darker-than-Black Nura-Rise-of-the-Yokai-Clan Cyborg-009 Oh-My-Goddess G-Gundam Air-Gear Natsume-s-Book-of-Friends Rising-of-the-Shield-Hero Danganronpa-The-Animation Infinite-Stratos KonoSuba-God-s-Blessing-on-This-Wonderful-World Rose-of-Versailles Matantei-Loki-Ragnarok S-A Date-A-Live Yuruyuri Dragon-Knights Clannad',
  movie:
    'Star-Wars Avengers Pirates-of-the-Caribbean How-to-Train-Your-Dragon X-Men-The-Movie High-School-Musical Rise-of-the-Guardians Star-Trek-2009 Frozen Thor Labyrinth Captain-America Pitch-Perfect Transformers Newsies Batman-Begins-Dark-Knight Camp-Rock Zootopia Kung-Fu-Panda Lion-King Tangled Descendants-2015 Inception Aliens-Predator Big-Hero-6 Matrix Fast-and-the-Furious Titanic Sweeney-Todd Godzilla Jurassic-Park Alice-in-Wonderland-2010 Wreck-It-Ralph James-Bond Alpha-and-Omega Covenant Beauty-and-the-Beast Sky-High Cars King-Arthur Sherlock-Holmes Guardians-of-the-Galaxy Rio Nightmare-Before-Christmas Phantom-of-the-Opera Mummy Toy-Story Pitch-Black-Chronicles-of-Riddick Moulin-Rouge Fantastic-Beasts-and-Where-to-Find-Them Lost-Boys Avatar Silence-of-the-Lambs-Hannibal-Red-Dragon-Hannibal-Rising Van-Helsing Mighty-Ducks Incredibles Alexander Just-My-Luck Aladdin Sound-of-Music Treasure-Planet Megamind Little-Mermaid Four-Brothers Underworld Peter-Pan Boondock-Saints Ice-Age Superman A-Nightmare-on-Elm-Street Shrek Rocky-Horror Back-to-the-Future Saw Princess-Diaries Repo-The-Genetic-Opera Tron Land-Before-Time K-Pop-Demon-Hunters Brokeback-Mountain Troy-2004 Breakfast-Club Suicide-Squad Halloween Pacific-Rim National-Treasure Mulan IT Stand-By-Me Tinkerbell Encanto Trolls Terminator Resident-Evil-series Despicable-Me School-of-Rock Balto 9 Across-the-Universe-2007 Monsters-Inc Maleficent Indiana-Jones LXG Fantastic-4 Night-at-the-Museum Scream Zombies Brave-2012 Red-Eye Kingsman-The-Secret-Service Great-Mouse-Detective A-Cinderella-Story Ghostbusters Mission-Impossible Dead-Poets-Society Addams-Family Cinderella Friday-the-13th Hotel-Transylvania Batman-1989 Corpse-Bride Hunchback-of-Notre-Dame Lemonade-Mouth Inside-Out Blade Dawn-of-the-Dead 13-Tzameti Meet-the-Robinsons Coco Child-s-Play x-men Battle-Royale Princess-and-the-Frog Hairspray Constantine Sing-2016 Final-Destination Pearl-Harbor Finding-Nemo Barbie A-Team Once-Upon-a-Time-in-Mexico Edward-Scissorhands Alice-in-Wonderland Dracula Bolt Bourne-series WALL-E A-Walk-to-Remember Patriot Wizard-of-Oz A-Bugs-Life Mary-Poppins Ocean-s-11 Man-From-U-N-C-L-E Pocahontas Now-You-See-Me Anastasia 101-102-Dalmatians Madagascar Step-Up Inglourious-Basterds Planet-of-the-Apes Ring-1998 Mad-Max 13-Ghosts Hercules Moana Monsters-vs-Aliens Crow Master-and-Commander Jungle-Book Secret-Window Snow-White-and-the-Seven-Dwarfs Grease Road-to-Eldorado Black-Panther Prince-of-Persia Fight-Club Sleeping-Beauty Zombieland King-Kong Men-In-Black Moon-Child Cruel-Intentions Hellraiser Lego-Movie St-Trinian-s Snow-White-and-the-Huntsman Spider-Man-Into-the-Spider-Verse Sorcerer-s-Apprentice-2010 Horton-Hears-a-Who Bollywood 10-Things-I-Hate-About-You Velvet-Goldmine Over-the-Hedge Doctor-Strange Epic Book-of-Life Venom',
  tv: 'Supernatural Glee Doctor-Who Sherlock Once-Upon-a-Time Buffy-The-Vampire-Slayer NCIS Vampire-Diaries Criminal-Minds Stargate-SG-1 CSI Merlin Teen-Wolf Castle Power-Rangers House-M-D Bones Grey-s-Anatomy Walking-Dead Law-and-Order-SVU Stargate-Atlantis Gilmore-Girls Torchwood Degrassi Victorious Smallville Big-Time-Rush One-Tree-Hill Charmed iCarly X-Files Game-of-Thrones Hannah-Montana Pretty-Little-Liars StarTrek-Voyager CSI-New-York 100 Lost Downton-Abbey Mentalist Angel-1999 Hawaii-Five-0 Arrow General-Hospital Rizzoli-Isles Austin-Ally Agents-of-S-H-I-E-L-D StarTrek-The-Original-Series Sonny-with-a-Chance Firefly Flash Big-Bang-Theory NCIS-Los-Angeles Dark-Angel CSI-Miami Heroes O-C Thunderbirds House-of-Anubis Supergirl Friends West-Wing Battlestar-Galactica-2003 C-I-D ER Chuck JAG StarTrek-The-Next-Generation Suits Life-With-Derek Alias Girl-Meets-World StarTrek-Enterprise True-Blood Veronica-Mars Psych Stranger-Things-2016 EXO-Next-Door White-Collar Law-and-Order-CI Wizards-of-Waverly-Place Leverage Numb3rs Sons-of-Anarchy Roswell Primeval Chicago-PD Rookie-Blue Man-From-UNCLE Kamen-Rider-Series Casualty Xena-Warrior-Princess Person-of-Interest Sanctuary Fringe Robin-Hood-BBC Skins Suite-Life-series Kickin-It M-A-S-H Riverdale That-70s-Show Office Lucifer American-Horror-Story Shadowhunters Major-Crimes Queer-as-Folk Magnificent-Seven Hogan-s-Heroes Originals Highlander-1992 Lizzie-McGuire South-of-Nowhere Hannibal Musketeers 24 Scarecrow-and-Mrs-King Warehouse-13 Lost-Girl Hollyoaks StarTrek-Deep-Space-Nine StarTrek-Other Starsky-and-Hutch Holby-City Scandal Prison-Break Farscape Super-Sentai-series Lab-Rats-2012 Days-of-Our-Lives Orange-Is-the-New-Black MI-5-Spooks Chicago-Fire Frasier Zoey-101 Blacklist Bonanza Instant-Star How-I-Met-Your-Mother Lie-to-Me Andromeda Scorpion Pretender Fosters MacGyver Blue-Bloods Emergency A-Team Tin-Man EastEnders Legends-of-Tomorrow Flashpoint Community Babylon-5 Sentinel Good-Omens Orphan-Black Coronation-Street Third-Watch Terminator-Sarah-Connor-Chronicles Gotham 7th-Heaven Bill Ashes-to-Ashes Without-a-Trace Scrubs Good-Wife Gunsmoke Grimm Shake-It-Up Mutant-X Dawson-s-Creek Waterloo-Road H2O-Just-Add-Water When-Calls-the-Heart Law-and-Order Alias-Smith-Jones Being-Human Covert-Affairs Tudors Burn-Notice Ugly-Betty One-Life-To-Live Legend-of-the-Seeker Revolution Moonlight Call-the-Midwife Madam-Secretary My-Babysitter-s-a-Vampire Home-and-Away Reign Passions New-Girl Nanny Boys-Before-Flowers SeaQuest Zorro Crossing-Jordan Daredevil',
  game: 'Pok%C3%A9mon Kingdom-Hearts Sonic-the-Hedgehog Final-Fantasy-VII Legend-of-Zelda Dragon-Age Mass-Effect Fire-Emblem Resident-Evil Super-Smash-Brothers Final-Fantasy-VIII Elder-Scrolls-series Mario Undertale Persona-Series Halo Harvest-Moon Ace-Attorney-series Fallout Five-Nights-at-Freddy-s Assassin-s-Creed Warcraft Minecraft League-of-Legends Mega-Man Warhammer Star-Wars Devil-May-Cry Tales-of-Symphonia Final-Fantasy-X Danganronpa Overwatch Tekken Genshin-Impact Star-Fox Final-Fantasy-XIII Final-Fantasy-I-VI Team-Fortress-2 Final-Fantasy-X-2 Spyro-the-Dragon Left-4-Dead Touhou-Project Final-Fantasy-IX Mortal-Kombat Silent-Hill Portal Dungeons-and-Dragons Golden-Sun Life-is-Strange Call-of-Duty Jak-and-Daxter Kirby Final-Fantasy-XII Metal-Gear Dynasty-Warriors Elsword Professor-Layton Final-Fantasy-XV My-Candy-Love King-of-Fighters StarCraft Grand-Theft-Auto Destiny World-Ends-With-You Tales-of-the-Abyss BioShock Tomb-Raider Suikoden Walking-Dead Megami-Tensei Sly-Cooper Hyperdimension-Neptunia Soul-Calibur Joker-Clover-Heart-no-Kuni-no-Alice Star-Ocean Animal-Crossing Mystic-Messenger Last-of-Us Higurashi-Umineko-series Inazuma-Eleven Castlevania Neopets Street-Fighter Fable Earthbound Metroid Splatoon Borderlands Tales-of-Vesperia Bionicle Ratchet-and-Clank Detroit-Become-Human Half-Life Azur-Lane Ragnarok-Online Baldur-s-Gate Maple-Story Dark-Souls Dead-or-Alive Legacy-of-Kain Dissidia-Final-Fantasy World-of-Darkness-series BlazBlue Slender Ib Doki-Doki-Literature-Club Diablo Corpse-Party Bully Rune-Factory-A-Fantasy-Harvest-Moon Witcher Monster-Hunter Final-Fantasy-XIV Magic-The-Gathering Red-Dead-Redemption RuneScape Gears-of-War Kid-Icarus Chrono-Trigger Xenosaga Kantai-Collection Legend-of-Dragoon Ace-Combat Crash-Bandicoot Saints-Row Touken-Ranbu Uncharted-series Batman-Arkham-series Sims Doom Stardew-Valley Bendy-and-the-Ink-Machine Final-Fantasy-XIII-2 Disgaea Neverwinter-Nights American-McGee-s-Alice Okami Trauma-Center Grand-Chase Until-Dawn Command-Conquer Choices Fatal-Frame Banjo-Kazooie Skylanders Psychonauts X-Com Chrono-Cross Phantasy-Star Final-Fantasy-Versus-XIII Far-Cry Mechwarrior-Battletech Guilty-Gear Dance-Central Arknights Minecraft-Story-Mode Cause-of-Death Wizard101 Roblox Warframe Dishonored inFAMOUS Final-Fantasy-Tactics Legend-of-Heroes Prototype Rainbow-Six-series Guild-Wars Vampire-The-Masquerade Dragon-Quest-Series Samurai-Warriors Wild-Arms NiGHTS Nier God-of-War Deltarune Breath-of-Fire Tales-of-Xillia Amnesia-The-Dark-Descent Xenoblade-Chronicles Cyberpunk-2077 Yandere-Simulator Dead-Space Final-Fantasy-XI Fate-Grand-Order Mana-series Final-Fantasy-Crystal-Chronicles Fusion-Fall Pikmin Senran-Kagura Armored-Core Club-Penguin Monster-Rancher-series Honkai-Star-Rail Bloody-Roar Baten-Kaitos Poppy-Playtime Donkey-Kong-Country Sono-Hanabira-ni-Kuchizuke-wo Xenogears',
  cartoon:
    'Avatar-Last-Airbender Teen-Titans My-Little-Pony Transformers-Beast-Wars Miraculous-Tales-of-Ladybug-Cat-Noir Danny-Phantom South-Park Young-Justice Ninja-Turtles Total-Drama-series X-Men-Evolution Legend-of-Korra Gravity-Falls Invader-Zim Kim-Possible Loud-House Adventure-Time Steven-Universe Powerpuff-Girls Ben-10 Code-Lyoko Phineas-and-Ferb Hey-Arnold Voltron-Legendary-Defender Ninjago Winx-Club Star-Wars-The-Clone-Wars Teenage-Mutant-Ninja-Turtles Codename-Kids-Next-Door Ed-Edd-n-Eddy Xiaolin-Showdown Alvin-and-the-Chipmunks Disney Star-Vs-The-Forces-of-Evil Scooby-Doo SpongeBob-SquarePants Penguins-of-Madagascar Star-Wars-Rebels Fairly-OddParents Oggy-and-the-Cockroaches BoBoiBoy Thomas-the-Tank-Engine Hazbin-Hotel Owl-House Gargoyles Gorillaz Happy-Tree-Friends Simpsons Super-Robot-Monkey-Team Daria Storm-Hawks Sofia-the-First Rugrats-All-Grown-Up PAW-Patrol Jimmy-Neutron Batman-the-Animated-Series W-I-T-C-H DuckTales G-I-Joe Regular-Show Amazing-World-of-Gumball Ever-After-High Family-Guy Lilo-Stitch Generator-Rex She-Ra-and-the-Princesses-of-Power Animaniacs Batman-Beyond Totally-Spies Helluva-Boss American-Dragon-Jake-Long ThunderCats Voltron Slugterra Boondocks Monster-High Arthur Looney-Tunes SWAT-Kats Class-of-the-Titans Rick-and-Morty DarkWing-Duck Grojband Static-Shock Ultimate-Spider-Man Mighty-Ducks Beetlejuice Amphibia Jackie-Chan-Adventures Metalocalypse Wild-Kratts Futurama Batman Iron-Man-Armored-Adventures Biker-Mice-From-Mars Foster-s-Home-for-Imaginary-Friends Randy-Cunningham-9th-Grade-Ninja Archer Trollhunters Recess Loonatics-Unleashed Jane-and-the-Dragon He-Man Ghost-Busters-Real-Extreme Smurfs Reboot Secret-Saturdays Dragon-Prince 6teen Star-Wars-The-Bad-Batch Grim-Adventures-of-Billy-Mandy El-Tigre Galactik-Football Samurai-Jack Pucca Littlest-Pet-Shop Tiny-Toon-Adventures Bluey WordGirl Care-Bears Elena-of-Avalor T-U-F-F-Puppy Arcane Real-Adventures-of-Jonny-Quest Courage-The-Cowardly-Dog Chaotic Buzz-Lightyear-of-Star-Command Captain-Planet Wolverine-the-X-Men Milo-Murphy-s-Law Rocket-Power OK-K-O-Let-s-Be-Heroes My-Life-as-a-Teenage-Robot Huntik-Secrets-Seekers Danger-Mouse Bob-s-Burgers Wakfu Chip-n-Dale-Rescue-Rangers Dude-That-s-My-Ghost Camp-Camp Mr-Peabody-Sherman Sonic-Boom Avengers-Earth-s-Mightiest-Heroes American-Dad Hot-Wheels-Battle-Force-5 Spectacular-Spider-Man Inspector-Gadget Wander-over-Yonder Beavis-and-Butt-Head Legion-of-Super-Heroes Veggie-Tales Magic-School-Bus Eddsworld Over-the-Garden-Wall Jem King-of-the-Hill Max-Steel Martin-Mystery Hanna-Barbera Murder-Drones Where-on-Earth-is-Carmen-Sandiego Lion-Guard Amazing-Digital-Circus Liberty-s-Kids Galaxy-Rangers X-Men TaleSpin Kick-Buttowski-Suburban-Daredevil Cyberchase Mickey-Mouse-Friends Sesame-Street Dexter-s-Laboratory Green-Lantern-The-Animated-Series Monster-Buster-Club Hilda Camp-Lazlo Dungeons-and-Dragons-1983 Jake-and-the-Never-Land-Pirates Bubble-Guppies Fillmore Johnny-Test Yin-Yang-Yo Motorcity Aqua-Teen-Hunger-Force NFL-Rush-Zone We-Bare-Bears Road-Rovers Dragon-Booster Monster-Allergy Sym-Bionic-Titan Star-Trek-Lower-Decks Space-Ghost AcceleRacers Monsuno Kid-vs-Kat Pinky-and-the-Brain Ghost-and-Molly-McGee Homestar-Runner Tom-and-Jerry Hero-108',
  comic:
    'Batman Homestuck X-Men Spider-Man Justice-League Marvel DC-Superheroes Iron-Man Avengers Teen-Titans Jhonen-Vasquez Superman Hellboy Peanuts Umbrella-Academy Nightwing Watchmen Calvin-Hobbes V-for-Vendetta Sandman Young-Justice Deadpool Young-Avengers Supergirl Adventures-of-Tintin Garfield Hanna-is-not-a-Boy-s-Name Legion-of-Super-Heroes Flash ElfQuest Teenage-Mutant-Ninja-Turtles Kick-Ass DC-Elseworlds Thor Captain-America Losers Green-Lantern Ultimate-Marvel Scott-Pilgrim Johnny-the-Homicidal-Maniac Walking-Dead Runaways Incredible-Hulk Wonder-Woman Fantastic-Four Red-Hood-and-the-Outlaws Ghost-Rider Punisher Robin Order-of-the-Stick Daredevil Stand-Still-Stay-Silent Sin-City Spawn Lackadaisy Romantically-Apocalyptic Bittersweet-Candy-Bowl Superboy VG-Cats Starfighter Two-Kinds Generation-X Grim-Tales Crow Check-Please Amulet Asterix 300 Girl-Genius Excalibur Housepets Fables Wildstorm-Heroes Amalgam-Comics Vertigo Star-Wars Birds-Of-Prey Hellblazer Aquaman A-Matter-of-Life-and-Death League-of-Extraordinary-Gentlemen X-Force Satan-and-Me 30-Days-of-Night Roman-Dirge Green-Arrow Gen13 Honeydew-Syndrome Scandinavia-and-the-World Marvel-Zombies Glass-Scientists Ava-s-Demon Zoophobia Spirou-et-Fantasio Les-tuniques-bleues I-Luv-Halloween Gunnerkrigg-Court Les-L%C3%A9gendaires Bizenghast Beano No-Rest-for-the-Wicked Captain-Marvel-Shazam Ms-Marvel Justice-Society-of-America 99 Bone Property-of-Hate Paranatural Uncle-Scrooge Lore-Olympus Doom-Patrol Spy-vs-Spy Warrior-U Teahouse Dreamer Saga Duck-Avenger Better-Days A-Contract-With-God Nimona',
  play: 'Screenplays RENT Wicked Les-Mis%C3%A9rables Cats Shakespeare Hamilton Newsies Starship Spring-Awakening 13 Dr-Horrible-s-Sing-Along-Blog We-Will-Rock-You Next-to-Normal Love-Never-Dies Book-of-Mormon Phantom-of-the-Opera Little-Shop-of-Horrors Dear-Evan-Hansen Romeo-Juliet Be-More-Chill Producers American-Idiot Legally-Blonde Sweeney-Todd Tanz-der-Vampire Avenue-Q Bare Into-the-Woods Jesus-Christ-Superstar A-Gentleman-s-Guide-to-Love-and-Murder Chess Macbeth Mozart-l-op%C3%A9ra-rock A-Midsummer-s-Night-Dream Starlight-Express Annie Oliver Cirque-du-Soleil Heathers Scene Elisabeth Hadestown Much-Ado-About-Nothing 1776 Jekyll-Hyde Holy-Musical-B-man In-the-Heights Seussical Hair Rom%C3%A9o-et-Juliette-de-la-Haine-%C3%A0-l-Amour Anastasia TeniMyu Guys-and-Dolls Fame Music-Man Gypsy Fiddler-on-the-Roof West-Side-Story 9-to-5 Nutcracker Othello Aida Hairspray Big-Bang Seven-Brides-for-Seven-Brothers Jersey-Boys A-Doll-s-House Sound-of-Music Miss-Saigon Ghost Bonnie-Clyde Company King-and-I Antigone Bye-Bye-Birdie Once-on-This-Island 25th-Annual-Putnam-County-Spelling-Bee Bat-Boy-The-Musical Razia-s-Shadow Passion A-Chorus-Line Addams-Family Six My-Fair-Lady If-Then Fantasticks Oklahoma Notre-Dame-de-Paris Wall BLACK-PEARL Last-Five-Years Anything-Goes BLACK-WHITE Oedipus-the-King Wonderland Guy-Who-Didn-t-Like-Musicals Extinction Come-From-Away Sunset-Boulevard Ride-The-Cyclone Urinetown 1789-les-amants-de-la-Bastille Zombie-Prom Rosencranz-and-Guilderstern-Are-Dead Evita Cabaret A-Man-of-No-Importance Cyrano-de-Bergerac Monty-Python-s-Spamalot Black-Friday Our-Town Priscilla-Queen-of-the-Desert Twelfth-Night How-to-Succeed-in-Business-Without-Really-Trying Curtains Dreamgirls Young-Frankenstein Mary-Poppins Closer',
  misc: 'Wrestling Misc-Books X-overs Vocaloid Misc-Plays-Musicals Web-Shows Misc-Tv-Shows Misc-Movies Anime-X-overs Misc-Anime-Manga Misc-Games Mythology Parodies-and-Spoofs Book-X-overs Buffy-X-overs Misc-Cartoons Cartoon-X-overs Greek-Mythology Misc-Comics Sailor-Moon-X-overs Game-X-overs Manhwa-Korean-Comics-%EB%A7%8C%ED%99%94 Red-vs-Blue Gundam-Wing-Sailor-Moon ManHua-Chinese-Comics-%E6%BC%AB%E7%94%BB Marching-Band TV-X-overs Radio-Dramas Digimon-Pokemon Movie-X-overs Final-Fantasy-X-overs Dragon-Ball-Z-Sailor-Moon SCP-Foundation-Mythos Norse-Mythology Hololive Japanese-Mythology Hypnosis-Mic-%E3%83%92%E3%83%97%E3%83%8E%E3%82%B7%E3%82%B9%E3%83%9E%E3%82%A4%E3%82%AF Welcome-to-Night-Vale Egyptian-Mythology Sanrio 17776-What-Football-Will-Look-Like-in-the-Future Finnish-Mythology Canaanite-Mythology Estonian-Mythology',
};

/** Offered before anything is typed. */
const POPULAR = ['book', 'anime', 'movie', 'tv', 'game', 'cartoon'].reduce<
  string[]
>(
  (paths, key) =>
    paths.concat(
      FANDOMS[key]
        .split(' ')
        .slice(0, 8)
        .map(slug => `${key}/${slug}`),
    ),
  [],
);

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
type Fandom = { path: string; name: string; title: string; index: number };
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
  version = '1.5.0';

  /** Where each page of the list on screen starts among the site's pages. */
  private listing = {
    key: '',
    starts: {} as Record<number, number>,
    firsts: {} as Record<number, string>,
  };
  private forms: Record<string, FandomForm> = {};
  private loadingForms: Record<string, Promise<FandomForm>> = {};
  private fandomNames: Fandom[] = [];
  /** The fandom last typed or used, whose characters can be suggested. */
  private currentFandom = '';
  private formTimer: ReturnType<typeof setTimeout> | undefined;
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

  /** The big fandoms with this in their name, closest and biggest first. */
  private bigFandoms(asked: string, section = ''): string[] {
    if (!this.fandomNames.length) {
      Object.keys(FANDOMS).forEach(key => {
        FANDOMS[key].split(' ').forEach((slug, index) => {
          const title = decodeURIComponent(slug).replace(/-/g, ' ');
          const path = `${key}/${slug}`;
          this.fandomNames.push({ path, title, name: plain(title), index });
        });
      });
    }
    const wanted = plain(asked);
    if (!wanted) return [];
    const rank = (fandom: Fandom) => {
      const at = fandom.name.indexOf(wanted);
      if (at < 1) return at ? -1 : fandom.name === wanted ? 0 : 1;
      return words(fandom.title).some(word => word.indexOf(wanted) === 0)
        ? 2
        : 3;
    };
    return this.fandomNames
      .filter(fandom => !section || fandom.path.indexOf(`${section}/`) === 0)
      .map(fandom => ({ fandom, rank: rank(fandom) }))
      .filter(item => item.rank !== -1)
      .sort((a, b) => a.rank - b.rank || a.fandom.index - b.fandom.index)
      .map(item => item.fandom.path);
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
    if (id || form.characters.length) {
      this.forms[fandom] = form;
      if (fandom === this.currentFandom) this.showForm(form);
    }
  }

  private form(fandom: string): Promise<FandomForm> {
    if (this.forms[fandom]) return Promise.resolve(this.forms[fandom]);
    if (!this.loadingForms[fandom]) {
      const done = () => {
        delete this.loadingForms[fandom];
      };
      this.loadingForms[fandom] = this.loadForm(fandom);
      this.loadingForms[fandom].then(done, done);
    }
    return this.loadingForms[fandom];
  }

  private async loadForm(fandom: string): Promise<FandomForm> {
    const $ = await this.page(`${this.site}${fandom}/?&srt=4&r=10`);
    this.readForm(fandom, $);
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
    const typed = filters?.fandom?.value?.trim() || '';
    const picked = filters?.fandomPick?.value || '';
    // Text that was changed after a choice from the list counts more.
    const usePicked =
      !!picked &&
      (!typed ||
        typed === picked ||
        plain(this.fandomTitle(picked)).indexOf(plain(typed)) !== -1);
    const fandom = usePicked
      ? picked
      : await this.findFandom(typed, filters?.section?.value || '');
    if (fandom) {
      this.currentFandom = fandom;
      if (this.forms[fandom]) this.showForm(this.forms[fandom]);
    }
    let withCast = filters?.cast?.value?.include || [];
    let withoutCast = filters?.cast?.value?.exclude || [];
    if (fandom && (withCast.length || withoutCast.length)) {
      // Choices made for another fandom stay ticked in the app.
      const { characters } = await this.form(fandom);
      const isHere = (name: string) =>
        characters.some(option => option.name === name);
      withCast = withCast.filter(isHere);
      withoutCast = withoutCast.filter(isHere);
    }
    chosen.characters = [...chosen.characters, ...withCast];
    chosen.noCharacters = [...chosen.noCharacters, ...withoutCast];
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
      add('v1', form.worlds.find(world => world.name === more.world)?.value);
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

  /**
   * LNReader 2.1.5 makes a list of suggestions but never shows it, so they are
   * also put in lists of their own. The app reads those lists again whenever one
   * is opened, as long as the filter stays the same object.
   */
  private showFandoms(paths: string[]) {
    const pick = this.filters.fandomPick;
    const before = pick.options.slice(1);
    // The app does not ask twice for the same text, so older answers stay.
    pick.options = [
      pick.options[0],
      ...paths.map(path => this.fandomOption(path)),
      ...before.filter(option => paths.indexOf(option.value) === -1),
    ].slice(0, 80);
  }

  private showForm(form: FandomForm, first: string[] = []) {
    const { cast, world } = this.filters;
    const title = this.fandomTitle(this.currentFandom);
    const names = form.characters
      .map(option => option.name)
      .filter((name, index, all) => all.indexOf(name) === index);
    cast.label = `Characters of ${title}`;
    cast.options = [
      ...first,
      ...names.filter(name => first.indexOf(name) === -1),
    ].map(name => ({ label: name, value: name }));
    world.label = `World of ${title}`;
    world.options = [
      { label: 'All', value: '' },
      ...form.worlds.map(({ name }) => ({ label: name, value: name })),
    ];
  }

  private fandomOption(path: string) {
    return {
      label: `${this.fandomTitle(path)} (${SECTIONS[path.split('/')[0]]})`,
      value: path,
    };
  }

  /** Suggests what can be typed in a filter. */
  async getFilterSuggestions(filterKey: string, query: string) {
    if (filterKey === 'fandom') return this.suggestFandoms(query);
    if (!this.currentFandom) throw new Error('Choose a fandom first.');
    const fandom = this.currentFandom;
    const form = await this.form(fandom);
    // Only the last name is still being typed; a choice replaces the whole text.
    const typed = query.split(',');
    const last = typed.pop() || '';
    const before = list(typed.join(','));
    const found = this.suggest(
      fandom,
      form.characters.filter(option => before.indexOf(option.name) === -1),
      last,
    );
    this.showForm(
      form,
      found.map(option => option.value),
    );
    return found.map(({ label, value }) => ({
      label,
      value: `${[...before, value].join(', ')}, `,
    }));
  }

  private suggestFandoms(query: string) {
    const path = this.fandomPath(query);
    const found = path ? [path] : this.bigFandoms(query);
    if (found.length) {
      this.currentFandom = found[0];
      const form = this.forms[found[0]];
      if (form) this.showForm(form);
      if (!path) {
        this.showFandoms(found.slice(0, 20));
        // Its characters are read once the typing seems to be over.
        clearTimeout(this.formTimer);
        this.formTimer = setTimeout(() => {
          this.form(found[0]).catch(() => undefined);
        }, TYPING_MS);
      }
    }
    if (path) {
      // Its characters are likely to be asked for next.
      this.form(path).catch(() => undefined);
      // The app keeps answers and would not ask again, but it forgets errors: a
      // fandom that is chosen a second time must be noticed too.
      throw new Error('This fandom is chosen already.');
    }
    return found.slice(0, 20).map(value => this.fandomOption(value));
  }

  private fandomTitle(path: string): string {
    return decodeURIComponent(
      path.replace(CROSSOVERS_END, '').replace(/^.*\//, ''),
    ).replace(/-/g, ' ');
  }

  /** The app keeps suggestions between fandoms, so each says whose it is. */
  private suggest(fandom: string, options: Option[], typed: string) {
    const wanted = plain(typed);
    if (!wanted) return [];
    const starts = (option: Option) =>
      plain(option.name).indexOf(wanted) === 0 ||
      words(option.name).some(word => word.indexOf(wanted) === 0);
    const close = options.filter(
      option => starts(option) || sameCharacter(typed, option.name),
    );
    const rest = options.filter(
      option =>
        close.indexOf(option) === -1 &&
        plain(option.name).indexOf(wanted) !== -1,
    );
    return [...close, ...rest].slice(0, 20).map(option => ({
      label: `${option.name} (${this.fandomTitle(fandom)})`,
      value: option.name,
    }));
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
    fandomPick: {
      label: 'Matching fandoms',
      value: '',
      options: [
        { label: 'The closest to what I typed', value: '' },
        ...POPULAR.map(path => this.fandomOption(path)),
      ],
      type: FilterTypes.Picker,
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
    cast: {
      label: 'Characters (tap after choosing a fandom)',
      value: {} as { include?: string[]; exclude?: string[] },
      options: [] as { label: string; value: string }[],
      type: FilterTypes.ExcludableCheckboxGroup,
    },
    characters: {
      label: 'Or type characters, with commas',
      value: '',
      autocomplete: true,
      type: FilterTypes.TextInput,
    },
    pairing: {
      label: 'Those characters as a pairing',
      value: false,
      type: FilterTypes.Switch,
    },
    noCharacters: {
      label: 'Or type characters to leave out',
      value: '',
      autocomplete: true,
      type: FilterTypes.TextInput,
    },
    world: {
      label: 'World (tap after choosing a fandom)',
      value: '',
      options: [{ label: 'All', value: '' }],
      type: FilterTypes.Picker,
    },
  } satisfies Filters;
}

export default new FanFictionNetPlugin();
