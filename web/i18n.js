// Interface language: Русский / Srpski (latinica) / English. Loaded in <head>.
// Choice kept in localStorage gspns.lang; first guess from the phone's language.
// Static HTML: data-i18n (text), data-i18n-ph (placeholder), data-i18n-title (title).
"use strict";

window.I18N = (() => {
  const KEY = "gspns.lang", LANGS = ["ru", "sr", "en"];
  const NAMES = { ru: "Русский", sr: "Srpski", en: "English" };
  const LOCALE = { ru: "ru-RU", sr: "sr-Latn-RS", en: "en-GB" };
  const D = {
    title: ["A2B Novi Sad", "A2B Novi Sad", "A2B Novi Sad"],
    short: ["A2B Novi Sad", "A2B Novi Sad", "A2B Novi Sad"],
    heroTitle: ["Куда едем?", "Kuda idemo?", "Where to?"],
    from: ["Откуда", "Odakle", "From"],
    to: ["Куда", "Kuda", "To"],
    fromPh: ["Откуда: адрес, место, остановка", "Odakle: adresa, mesto, stajalište", "From: address, place, stop"],
    toPh: ["Куда: например, Кисачка 50 или вокзал", "Kuda: npr. Kisačka 50 ili Železnička stanica", "To: e.g. Kisačka 50 or railway station"],
    myLoc: ["Моё местоположение", "Moja lokacija", "My location"],
    starAdd: ["Добавить «Куда» в избранное", "Dodaj „Kuda“ u omiljene", "Add destination to favourites"],
    starOn: ["Уже в избранном", "Već u omiljenim", "Already in favourites"],
    swap: ["Поменять местами", "Zameni", "Swap"],
    now: ["Сейчас", "Sada", "Now"],
    depAt: ["Отправление в", "Polazak u", "Depart at"],
    find: ["Найти", "Traži", "Search"],
    prev: ["◀ Шаг", "◀ Korak", "◀ Step"],
    next: ["Шаг ▶", "Korak ▶", "Step ▶"],
    finish: ["Завершить", "Završi", "Finish"],
    whereAmI: ["Где я", "Gde sam", "Where am I"],
    themeAuto: ["◐ Авто", "◐ Auto", "◐ Auto"],
    themeLight: ["☀ Светлая", "☀ Svetla", "☀ Light"],
    themeDark: ["☾ Тёмная", "☾ Tamna", "☾ Dark"],
    themeAutoTip: ["Тёмная после заката ({set}), светлая с восхода ({rise})", "Tamna posle zalaska ({set}), svetla od izlaska ({rise})", "Dark after sunset ({set}), light from sunrise ({rise})"],
    themeTip: ["Тема оформления", "Tema", "Theme"],
    mapBtn: ["Карта", "Mapa", "Map"],
    pickHint: ["Нажмите на остановку или любое место на карте", "Dodirnite stajalište ili bilo koje mesto na mapi", "Tap a bus stop or any place on the map"],
    settings: ["Настройки", "Podešavanja", "Settings"],
    aboutText: ["Приложение строит маршруты по Нови-Саду на автобусе и пешком: какой автобус, где сесть, когда выйти.", "Aplikacija pravi rute po Novom Sadu autobusom i pešice: koji autobus, gde ući i kada izaći.", "The app plans trips around Novi Sad by bus and on foot: which bus, where to get on and when to get off."],
    dev: ["Разработчик", "Autor", "Developer"],
    devName: ["Дмитрий Овчинников", "Dmitry Ovchinnikov", "Dmitry Ovchinnikov"],
    contact: ["Обратная связь и реклама", "Kontakt i oglašavanje", "Feedback and advertising"],
    srcH: ["Откуда данные", "Izvori podataka", "Where the data comes from"],
    privH: ["Ваши данные", "Vaši podaci", "Your data"],
    privText: ["<p>Регистрации нет. Местоположение обрабатывается только в телефоне, мы его не получаем.</p><p>Избранное, история и настройки хранятся только в телефоне. Они удаляются вместе с приложением.</p><p>Что уходит в сеть:</p><ul><li>Cloudflare (США): хранит сайт и считает посещения. Как любой сайт, видит IP-адрес и тип устройства.</li><li>OpenFreeMap (ЕС): присылает карту и видит IP-адрес и показанный участок карты.</li></ul><p>Это нужно, чтобы приложение работало и мы знали, сколько людей им пользуется (законный интерес). Мы сами не храним данные, по которым вас можно узнать.</p><p>Вы можете спросить о своих данных, попросить их удалить или возразить против обработки: напишите на почту выше. Пожаловаться можно уполномоченному по защите данных Сербии: poverenik.rs.</p>", "<p>Nema registracije. Lokacija se obrađuje samo u telefonu, mi je ne dobijamo.</p><p>Omiljena mesta, istorija i podešavanja čuvaju se samo u telefonu. Brišu se zajedno sa aplikacijom.</p><p>Šta ide preko mreže:</p><ul><li>Cloudflare (SAD): čuva sajt i broji posete. Kao i svaki sajt, vidi IP adresu i vrstu uređaja.</li><li>OpenFreeMap (EU): šalje mapu i vidi IP adresu i prikazani deo mape.</li></ul><p>To je potrebno da bi aplikacija radila i da bismo znali koliko ljudi je koristi (legitimni interes). Mi sami ne čuvamo podatke po kojima vas je moguće prepoznati.</p><p>Možete pitati za svoje podatke, tražiti brisanje ili uložiti prigovor na obradu: pišite na adresu iznad. Pritužbu možete podneti Povereniku: poverenik.rs.</p>", "<p>There is no sign-up. Your location is processed only on the phone, we never receive it.</p><p>Favourites, history and settings are kept only on the phone. They are removed together with the app.</p><p>What goes over the network:</p><ul><li>Cloudflare (USA): hosts the site and counts visits. Like any site, it sees the IP address and device type.</li><li>OpenFreeMap (EU): sends the map and sees the IP address and the map area shown.</li></ul><p>This is needed for the app to work and to know how many people use it (legitimate interest). We do not keep data that could identify you.</p><p>You can ask about your data, ask to delete it or object to its processing: write to the address above. Complaints go to the Serbian data protection commissioner: poverenik.rs.</p>"],
    termH: ["Условия использования", "Uslovi korišćenja", "Terms of use"],
    termText: ["<p>Приложение бесплатное и предоставляется как есть. Пользуясь им, вы соглашаетесь с этими условиями.</p><p>Время автобусов примерное: они могут опоздать, поехать в объезд или не прийти. Важные поездки сверяйте с официальным расписанием.</p><p>В пути следите за дорогой, а не за экраном, и соблюдайте правила движения.</p><p>Разработчик не отвечает за опоздания и ошибки в данных в той мере, в какой это допускает закон.</p><p>Реклама всегда подписана. За товары и услуги отвечает рекламодатель.</p>", "<p>Aplikacija je besplatna i nudi se takva kakva jeste. Korišćenjem prihvatate ove uslove.</p><p>Vremena autobusa su okvirna: mogu da kasne, idu obilaznicom ili ne dođu. Za važna putovanja proverite zvanični red vožnje.</p><p>Na putu pratite saobraćaj, a ne ekran, i poštujte saobraćajne propise.</p><p>Autor ne odgovara za kašnjenja i greške u podacima u meri u kojoj to zakon dozvoljava.</p><p>Oglasi su uvek označeni. Za robu i usluge odgovara oglašivač.</p>", "<p>The app is free and provided as is. By using it you accept these terms.</p><p>Bus times are approximate: buses can run late, take a detour or not come. Check important trips against the official timetable.</p><p>On the way watch the road, not the screen, and follow traffic rules.</p><p>The developer is not liable for delays or errors in the data to the extent the law allows.</p><p>Ads are always labelled. The advertiser is responsible for the goods and services.</p>"],
    about: ["О приложении", "O aplikaciji", "About"],
    pickOnMap: ["Выбрать на карте", "Izaberi na mapi", "Choose on the map"],
    nextAdd: ["Ещё пункт", "Još jedno mesto", "Add a point"],
    nextPh: ["А потом куда", "A onda kuda", "And then where"],
    dragRow: ["Потяните, чтобы переставить", "Povucite da promenite redosled", "Drag to reorder"],
    onward: ["▶ Еду дальше", "▶ Nastavi dalje", "▶ Continue"],
    partTo: ["Сначала: {p}", "Prvo: {p}", "First: {p}"],
    partNext: ["Потом: {p}", "Zatim: {p}", "Then: {p}"],
    partNote: ["Автобус подберётся, когда нажмёте «Еду дальше»", "Autobus se bira kada dodirnete „Nastavi dalje“", "The bus is chosen when you tap Continue"],
    viaTotal: ["Вся дорога {m} мин, не считая времени на месте", "Ceo put {m} min, bez zadržavanja", "{m} min in total, not counting the stop"],
    nearest: ["ближайшие: {t}", "najbliži: {t}", "next: {t}"],
    close: ["Закрыть", "Zatvori", "Close"],
    today: ["Сегодня", "Danas", "Today"],
    tomorrow: ["Завтра", "Sutra", "Tomorrow"],
    noBuses: ["В ближайшие часы автобусов нет", "Nema autobusa u narednim satima", "No buses in the next hours"],
    ad: ["Реклама", "Reklama", "Ad"],
    langShort: ["Язык", "Jezik", "Language"],
    themeShort: ["Тема", "Tema", "Theme"],
    histEmpty: ["Здесь появятся ваши поездки", "Ovde će se pojaviti vaše vožnje", "Your trips will appear here"],
    langTip: ["Язык", "Jezik", "Language"],
    fromHere: ["Отсюда", "Odavde", "From here"],
    toHere: ["Сюда", "Ovde", "To here"],
    geoDenied: ["Геопозиция запрещена в настройках. Введите адрес «Откуда».", "Lokacija je zabranjena u podešavanjima. Unesite adresu „Odakle“.", "Location access is blocked. Enter the From address."],
    searching: ["Ищу адрес…", "Tražim adresu…", "Looking up the address…"],
    geoFail: ["Поиск адреса недоступен: {e}", "Pretraga adrese nije dostupna: {e}", "Address search unavailable: {e}"],
    notFound: ["«{q}» не найдено. Попробуйте иначе или нажмите на карту.", "„{q}“ nije pronađeno. Pokušajte drugačije ili dodirnite mapu.", "“{q}” not found. Try another spelling or tap the map."],
    pickOne: ["Выберите вариант из списка.", "Izaberite iz liste.", "Pick one from the list."],
    nearNum: ["ближайший дом к № {n}", "najbliži broj {n}", "nearest to no. {n}"],
    busStop: ["остановка", "stajalište", "bus stop"],
    favs: ["Избранное", "Omiljeno", "Favourites"],
    recent: ["Недавние", "Nedavno", "Recent"],
    loadingTT: ["Расписание ещё загружается…", "Red vožnje se još učitava…", "The timetable is still loading…"],
    locating: ["Определяю местоположение…", "Određujem lokaciju…", "Getting your location…"],
    noFix: ["Нет геопозиции. Введите адрес «Откуда».", "Nema lokacije. Unesite adresu „Odakle“.", "No location. Enter the From address."],
    needTo: ["Укажите, куда ехать.", "Unesite kuda idete.", "Enter where you are going."],
    routing: ["Строю маршрут…", "Tražim vezu…", "Finding a route…"],
    planInfo: ["{day}, расписание с {from} · обновлено {time}", "{day}, red vožnje od {from} · osveženo {time}", "{day}, timetable from {from} · updated {time}"],
    noRoute: ["Автобусом не найдено (дальше 1,3 км от остановок или нет рейсов в ближайшие часы).", "Nema veze autobusom (dalje od 1,3 km od stajališta ili nema polazaka narednih sati).", "No bus connection (over 1.3 km from a stop, or no departures in the next hours)."],
    min: ["мин", "min", "min"],
    direct: ["без пересадок", "bez presedanja", "direct"],
    walkMin: ["пешком {m} мин", "pešice {m} min", "walk {m} min"],
    go: ["▶ В путь", "▶ Kreni", "▶ Start"],
    onFoot: ["Пешком", "Pešice", "On foot"],
    walkNote: ["≈ {km} км по прямой с поправкой на улицы", "≈ {km} km vazdušnom linijom, uz korekciju za ulice", "≈ {km} km straight line, adjusted for streets"],
    toDestLeg: ["до места назначения", "do odredišta", "to the destination"],
    toStopLeg: ["до остановки {s}", "do stajališta {s}", "to stop {s}"],
    fromTerm: ["отправление с конечной по расписанию", "polazak sa okretnice po redu vožnje", "leaves the terminus (timetable)"],
    termAt: ["с конечной в {t} по расписанию", "sa okretnice u {t} po redu vožnje", "leaves the terminus at {t} (timetable)"],
    houses3d: ["Вид карты: 2D / 3D", "Prikaz mape: 2D / 3D", "Map view: 2D / 3D"],
    compassRefused: ["нет доступа к компасу — закройте приложение, откройте снова и разрешите", "nema pristupa kompasu — zatvorite aplikaciju, otvorite ponovo i dozvolite", "no compass access — close the app, open it again and allow"],
    noCompass: ["компас выключен — нажмите здесь", "kompas je isključen — dodirnite ovde", "compass is off — tap here"],
    liveNow: ["подходит", "stiže", "arriving"],
    alsoAt: ["следующие: {t}", "sledeći: {t}", "next: {t}"],
    dirTo: ["в сторону {h}", "pravac {h}", "towards {h}"],
    stopsN: ["{n} ост.", "{n} stan.", "{n} stops"],
    exitAt: ["выход", "izlaz", "get off"],
    lineTip: ["Линия {l}: {h}", "Linija {l}: {h}", "Line {l}: {h}"],
    loading: ["Загружаю расписание…", "Učitavam red vožnje…", "Loading the timetable…"],
    loadFail: ["Не удалось загрузить расписание: {e}", "Red vožnje nije učitan: {e}", "Could not load the timetable: {e}"],
    footData: ["Расписание: официальный сайт {link} (действует с {from}), обновлено {built}.", "Red vožnje: zvanični sajt {link} (važi od {from}), osveženo {built}.", "Timetable: official site {link} (valid from {from}), updated {built}."],
    footApprox: ["GSP публикует время отправления только с конечных. На других остановках время примерное, мы отмечаем его так: {a}. Когда автобус уже едет, показываем живое время по его движению.", "GSP objavljuje samo polaske sa okretnica. Na ostalim stajalištima vreme je okvirno i označavamo ga ovako: {a}. Kada je autobus već na liniji, prikazujemo vreme uživo prema njegovom kretanju.", "GSP publishes departures from the terminus only. At other stops the time is approximate and marked like this: {a}. Once the bus is on its way, we show live time based on its movement."],
    approxWord: ["~время", "~vreme", "~time"],
    aboutShort: ["Неофициальное приложение · подробнее", "Nezvanična aplikacija · više", "Unofficial app · more"],
    unofficial: ["Неофициальное приложение, не связано с ЈГСП «Нови-Сад».", "Nezvanična aplikacija, nije povezana sa JGSP „Novi Sad“.", "Unofficial app, not affiliated with JGSP Novi Sad."],
    footOsm: ["Адреса и карта: © участники OpenStreetMap, OpenFreeMap.", "Adrese i mapa: © OpenStreetMap saradnici, OpenFreeMap.", "Addresses and map: © OpenStreetMap contributors, OpenFreeMap."],
    updFail: ["Последнее обновление не удалось: {e}", "Poslednje osvežavanje nije uspelo: {e}", "The last update failed: {e}"],
    dayR: ["рабочий день", "radni dan", "weekday"],
    dayS: ["суббота", "subota", "Saturday"],
    dayN: ["воскресенье", "nedelja", "Sunday"],
    dayP: ["праздник", "praznik", "holiday"],
    // follow mode
    gpsInfo: ["GPS ±{a} м · {s} с назад", "GPS ±{a} m · pre {s} s", "GPS ±{a} m · {s} s ago"],
    noGps: ["нет GPS — нажмите в списке внизу, где вы сейчас", "nema GPS-a — u listi ispod dodirnite gde ste sada", "no GPS — tap in the list below where you are now"],
    stepOf: ["Шаг {i} из {n}", "Korak {i} od {n}", "Step {i} of {n}"],
    arriveAt: ["приезд ~{t}", "dolazak ~{t}", "arrive ~{t}"],
    arrived: ["Вы на месте 🎉", "Stigli ste 🎉", "You have arrived 🎉"],
    toDest: ["🚶 До места назначения {d}", "🚶 Do odredišta {d}", "🚶 To the destination {d}"],
    walkApprox: ["≈ {m} мин пешком", "≈ {m} min pešice", "≈ {m} min walk"],
    atStop: ["🚏 Вы на остановке", "🚏 Na stajalištu ste", "🚏 You are at the stop"],
    goToStop: ["🚶 Идите к остановке", "🚶 Idite do stajališta", "🚶 Walk to the stop"],
    atTime: ["в {t}", "u {t}", "at {t}"],
    inMin: ["(через {m} мин)", "(za {m} min)", "(in {m} min)"],
    arriving: ["(подходит)", "(stiže)", "(arriving)"],
    missed: ["(по расписанию уже ушёл — ждите следующий)", "(po redu vožnje je već otišao — sačekajte sledeći)", "(already left per timetable — wait for the next one)"],
    waitBus: ["Ждите автобус", "Sačekajte autobus", "Wait for the bus"],
    stopCap: ["Остановка", "Stajalište", "Stop"],
    exitCap: ["Выход", "Izlaz", "Get off at"],
    exitNext: ["🔔 Выходите на следующей!", "🔔 Izlazite na sledećem!", "🔔 Get off at the next stop!"],
    yourStop: ["🔔 Ваша остановка — выходите", "🔔 Vaše stajalište — izlazite", "🔔 Your stop — get off"],
    leftN: ["Осталось {n} {w}", "Još {n} {w}", "{n} {w} to go"],
    nextCap: ["Следующая", "Sledeće", "Next"],
    sheetStops: ["Маршрут и остановки", "Ruta i stajališta", "Route and stops"],
    byTT: ["по расписанию", "po redu vožnje", "timetable"],
    // favourites / history
    favPrompt: ["Название (например: Дом, Работа):", "Naziv (npr. Kuća, Posao):", "Name (e.g. Home, Work):"],
    pickToFirst: ["Сначала выберите адрес «Куда».", "Prvo izaberite adresu „Kuda“.", "Choose a destination first."],
    favRemove: ["Убрать «{l}» из избранного?", "Ukloniti „{l}“ iz omiljenih?", "Remove “{l}” from favourites?"],
    favHint: ["☆ — сохранить адрес «Куда» в избранное", "☆ — sačuvaj adresu „Kuda“ u omiljene", "☆ — save the destination as a favourite"],
    done: ["Готово", "Gotovo", "Done"],
    favEdit: ["Удалить из избранного", "Ukloni iz omiljenih", "Remove favourites"],
    history: ["История", "Istorija", "History"],
    clear: ["очистить", "obriši", "clear"],
    clearConfirm: ["Очистить историю поездок и недавние адреса?", "Obrisati istoriju vožnji i nedavne adrese?", "Clear trip history and recent places?"],
    // install screen
    instTitle: ["Установите приложение", "Instalirajte aplikaciju", "Install the app"],
    instWhy: ["Маршруты по официальному расписанию автобусов Нови-Сада, слежение за поездкой и подсказка, где выходить. Бесплатно, без регистрации.", "Rute po zvaničnom redu vožnje autobusa u Novom Sadu, praćenje vožnje i upozorenje gde da izađete. Besplatno, bez registracije.", "Routes from the official Novi Sad bus timetable, trip tracking and a reminder where to get off. Free, no sign-up."],
    instIos1: ["Нажмите кнопку «Поделиться» {icon} внизу Safari", "Dodirnite dugme „Podeli“ {icon} na dnu Safarija", "Tap the Share button {icon} at the bottom of Safari"],
    instIos2: ["Прокрутите и выберите «На экран „Домой“» {icon}", "Skrolujte i izaberite „Dodaj na početni ekran“ {icon}", "Scroll down and choose “Add to Home Screen” {icon}"],
    instIos3: ["Нажмите «Добавить» и откройте приложение с иконки", "Dodirnite „Dodaj“ i otvorite aplikaciju sa ikonice", "Tap “Add”, then open the app from its icon"],
    instAndBtn: ["Установить", "Instaliraj", "Install"],
    instAnd1: ["Откройте меню ⋮ в Chrome справа вверху", "Otvorite meni ⋮ u Chrome-u gore desno", "Open the ⋮ menu in Chrome, top right"],
    instAnd2: ["Выберите «Установить приложение» или «Добавить на главный экран»", "Izaberite „Instaliraj aplikaciju“ ili „Dodaj na početni ekran“", "Choose “Install app” or “Add to Home screen”"],
    instInApp: ["Вы открыли ссылку внутри другого приложения. Отсюда установить нельзя.", "Link je otvoren unutar druge aplikacije. Odavde ne može da se instalira.", "This link is open inside another app. It can’t be installed from here."],
    instInAppIos: ["Нажмите ⋯ или {icon} и выберите «Открыть в Safari», затем следуйте шагам.", "Dodirnite ⋯ ili {icon} i izaberite „Otvori u Safariju“, pa pratite korake.", "Tap ⋯ or {icon} and choose “Open in Safari”, then follow the steps."],
    instInAppAnd: ["Нажмите ⋮ и выберите «Открыть в Chrome» (или «Открыть в браузере»).", "Dodirnite ⋮ i izaberite „Otvori u Chrome-u“ (ili „Otvori u pregledaču“).", "Tap ⋮ and choose “Open in Chrome” (or “Open in browser”)."],
    instCopy: ["Скопировать ссылку", "Kopiraj link", "Copy link"],
    instCopied: ["Ссылка скопирована — вставьте её в Safari или Chrome", "Link je kopiran — nalepite ga u Safari ili Chrome", "Link copied — paste it into Safari or Chrome"],
    instIosOther: ["На iPhone установить можно только из Safari. Откройте эту ссылку в Safari.", "Na iPhone-u se instalira samo iz Safarija. Otvorite ovaj link u Safariju.", "On iPhone the app can only be installed from Safari. Open this link in Safari."],
    instAfter: ["После установки откройте приложение с иконки на экране «Домой».", "Posle instalacije otvorite aplikaciju sa ikonice na početnom ekranu.", "After installing, open the app from the icon on your home screen."],
  };
  const PLURAL = {
    stops: [["остановка", "остановки", "остановок"], ["stajalište", "stajališta", "stajališta"], ["stop", "stops", "stops"]],
    transfers: [["пересадка", "пересадки", "пересадок"], ["presedanje", "presedanja", "presedanja"], ["transfer", "transfers", "transfers"]],
  };

  function detect() {
    const saved = localStorage.getItem(KEY);
    if (LANGS.includes(saved)) return saved;
    for (const l of navigator.languages || [navigator.language || "en"]) {
      const c = l.toLowerCase().slice(0, 2);
      if (["ru", "uk", "be", "kk"].includes(c)) return "ru";
      if (["sr", "hr", "bs", "sh", "me", "mk", "sl"].includes(c)) return "sr";
      if (c === "en") return "en";
    }
    return "en";
  }
  let lang = detect();
  const ix = () => LANGS.indexOf(lang);

  function t(key, vars) {
    const row = D[key];
    let s = row ? row[ix()] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    return s;
  }
  function plural(n, what) {
    const f = PLURAL[what][ix()];
    if (lang === "en") return n === 1 ? f[0] : f[1];
    const m10 = n % 10, m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? f[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? f[1] : f[2];
  }
  const hooks = [];
  function apply(root = document) {
    document.documentElement.lang = lang === "sr" ? "sr-Latn" : lang;
    root.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll("[data-i18n-ph]").forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    root.querySelectorAll("[data-i18n-title]").forEach(el => { el.title = t(el.dataset.i18nTitle); });
    const meta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (meta) meta.content = t("short");
    document.title = t("title");
  }
  function set(l, remember = true) {
    if (!LANGS.includes(l)) return;
    lang = l;
    if (remember) localStorage.setItem(KEY, l);
    apply();
    hooks.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  }
  document.addEventListener("DOMContentLoaded", () => {
    apply();
  });
  return {
    t, plural, set, apply, onChange: f => hooks.push(f), chosen: () => !!localStorage.getItem(KEY),
    get lang() { return lang; }, get locale() { return LOCALE[lang]; }, LANGS, NAMES,
  };
})();
const T = (k, v) => I18N.t(k, v);
