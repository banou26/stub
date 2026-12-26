# Translation glossary

Each `<tag>.json` here holds one language's text, keyed by the English message id (its English, plus `#description`
when two messages read alike). Whoever adds or changes an English string translates it into every catalogue in the
same change, using the terms below, and runs `npm run i18n:check`.

## Every language

- **Never translated:** Stub, FKN, Social (the app, formerly FKN Social), AniList, MyAnimeList, Crunchyroll, Netflix,
  Prime Video, JustWatch, IMDb, TMDB, Rotten Tomatoes, AnimeThemes, trace.moe, and the format codes TV, OVA, ONA.
- **No em or en dash** (U+2014, U+2013), even where the language's typography uses one: restructure, or use a comma,
  a colon, a plain hyphen or the language's own range mark (`～` in Japanese, `~` in Korean, `至` in Chinese).
- **French and Italian** write the typographic apostrophe `’`. French puts a no-break space (U+00A0) before `?` and `:`.
- **Japanese and Chinese** put a space between their own text and a Latin name (`{name} にサインインしました。`,
  `已登录 {name}。`), none beside full-width punctuation and none beside a number (`{count}件のソース`, `共{count}集`).
  Korean and Turkish add no particle or suffix that changes with the name: `{name}에`, `{name} hesabına`.
- **Short labels.** On a 390 px phone a fact's label wraps past 11rem, and the Relations heading and the graph button
  beside it must share one line: the page holds that line's place while sources answer, and a second line moves
  everything under it. The button is a noun phrase in every language for that reason.
- **Plurals** carry every form the language needs (the check names a missing one): Russian and Polish
  `one, few, many, other`, and Ukrainian too; Czech and Romanian `one, few, other`; Japanese, Korean, Chinese,
  Indonesian, Malay and Thai `other` alone; Vietnamese `one, other` with the same text in both, since CLDR 49
  (Node 26.13) gives it a `one` for 0 and 1 that older Node lacks; Hindi `one, other`, its `one` taking 0 as well; Arabic
  `zero, one, two, few, many, other`; Hebrew `one, two, other`. Romanian puts `de` before a noun from 20 on
  (`{count} de episoade`), and Hungarian keeps the noun singular after a number (`{count} rész`). Arabic and Hebrew write one and two in words (`حلقة واحدة`, `حلقتان`, `פרק אחד`,
  `שני פרקים`), so their `one` and `two` branches hold no `{count}`. A count is written as the English writes it:
  `{count}` as given, never `#` or `{count, number}`, which group it (`1.100 Folgen`); the check names either form
  where the English lacks it.
- **A date range** joins a year or a month alone as often as a day (`1998`, `avr. 1998`, `3 avr. 1998`), so its words
  fit all three: French and Italian write `{start} - {end}`, since du/au and dal/al fit a day alone.
- **A value Intl writes** (`{countdown}` is `2 Tage, 3 Stunden`, `{day}` a year, a month or a day) comes in the
  nominative, so the words around it ask no case of it: German `noch {countdown}` and `Bis Folge {episode}:` where
  `in` would want `Tagen`, Polish `jeszcze {countdown}` where `za` would want `godzinę`, and a colon before `{day}`.
  So does a label another message gives, such as a chip's `{filter}` (`Зима`, `Komedia`): Russian `Убрать фильтр
  «{filter}»` and Polish `Usuń filtr „{filter}”`, where the verb alone would want `Зиму` and `Komedię`.

- **Arabic and Hebrew** read right to left, and `src/i18n` isolates each plain value at load, so a catalogue holds no
  direction mark. Brand names stay in Latin script, and a prefix joins one the way the language writes it: Arabic
  `لـ {name}` and `بـ {name}`, Hebrew `ב-{name}` and `מ-{name}`. Arabic writes its own comma and question mark (`،`, `؟`)
  and guillemets (`«{term}»`), Hebrew gershayim (`״{term}״`) and geresh in loanwords (`צ׳אט`, `ז׳אנרים`). A value beside
  an adjective or a past verb would ask it to agree with a number or a person nobody knows, so the line is a label and a
  colon: `جاهز: {count}`, `מוכנים: {count}`, `{member}: إيقاف مؤقت`, `{member}: השהיה`.
  The isolate splits a value from a Latin letter touching it, so the speed reads `×{rate}` where other languages write
  `{rate}x`, and the version `الإصدار {version}`, `גרסה {version}`. A format's name leads with the language's own letters
  (`مسلسل TV قصير`, `סדרת TV קצרה`), since a fact's value takes its direction from its first letter.

- **Wave 2.** A value takes no case ending: Hungarian writes it after a colon or in parentheses (`Mentés ide: {name}`,
  `A mentés nem sikerült ({name})`), since a suffix would follow the value's own vowels. A past verb beside
  `{member}` would agree with a gender nobody knows in Ukrainian and Czech, so their chat lines are a label and a
  colon as Russian's are (`{member}: пауза`, `{member}: pauza`); Hindi's `ने` form agrees with the object instead
  (`{member} ने रोका`). Thai ends a sentence with no full stop and parts clauses with a space, Hindi ends one with
  `।`, Greek asks with `;`. Ukrainian writes the apostrophe `’` (`об’єднання`), Romanian the comma-below `ș` and `ț`.
  Indonesian and Malay share words, not a vocabulary: `Masuk` and `Log masuk`, `Subtitel` and `Sari kata`,
  `Pengaturan` and `Tetapan`.

## Register and terms

| | register | episode | a show's season | broadcast season | series (a franchise) | source (adapted from) |
| --- | --- | --- | --- | --- | --- | --- |
| `es-419` | tú, infinitive on buttons | episodio | temporada | Temporada | Franquicia | Obra original |
| `pt-BR` | você, infinitive on buttons | episódio | temporada | Temporada | Franquia | Obra original |
| `fr` | vous, infinitive on buttons | épisode | saison | Saison | Franchise | Œuvre originale |
| `de` | du, infinitive on buttons | Folge | Staffel | Saison | Reihe | Vorlage |
| `it` | tu | episodio | stagione | Stagione | Franchise | Opera originale |
| `ru` | вы | серия | сезон | Сезон | Франшиза | Первоисточник |
| `ja` | です・ます where a sentence is needed | 話 (a count), エピソード | シーズン | 放送時期 | シリーズ | 原作 |
| `ko` | 해요체 where a sentence is needed | 화 (a count), 에피소드 | 시즌 | 방영 분기 | 시리즈 | 원작 |
| `zh-Hans` | 你 | 集 | 季 | 季度 | 系列 | 原作 |
| `zh-Hant` | 你 | 集 | 季 | 季度 | 系列 | 原作 |
| `tr` | siz | bölüm | sezon | Sezon | Seri | Kaynak eser |
| `pl` | ty, or impersonal | odcinek | sezon | Sezon | Seria | Pierwowzór |
| `ar` | imperative in the masculine singular in a sentence, the verbal noun on buttons | حلقة | موسم | الموسم | السلسلة | العمل الأصلي |
| `he` | imperative in the plural in a sentence, the action noun on buttons | פרק | עונה | עונה | זיכיון | יצירת המקור |
| `id` | Anda, the verb's base form on buttons | episode | musim | Musim | Waralaba | Karya asli |
| `ms` | anda, the verb's base form on buttons | episod | musim | Musim | Francais | Karya asal |
| `vi` | bạn | tập | mùa | Mùa | Loạt tác phẩm | Nguyên tác |
| `th` | polite, a pronoun (คุณ) only where needed | ตอน | ซีซัน | ฤดูกาล | แฟรนไชส์ | ต้นฉบับ |
| `hi` | आप, the polite imperative (-ें) on buttons | एपिसोड | सीज़न | सीज़न | फ़्रेंचाइज़ी | मूल रचना |
| `uk` | ви | серія | сезон | Сезон | Франшиза | Першоджерело |
| `nl` | je, infinitive on buttons | aflevering | seizoen | Seizoen | Franchise | Bronmateriaal |
| `sv` | du, imperative on buttons | avsnitt | säsong | Säsong | Franchise | Förlaga |
| `cs` | vy, infinitive on buttons | díl | řada | Sezóna | Franšíza | Předloha |
| `el` | εσείς, the action noun on buttons | επεισόδιο | σεζόν | Περίοδος | Σειρά έργων | Πρωτότυπο έργο |
| `ro` | dumneavoastră, the polite imperative on buttons | episod | sezon | Sezon | Franciză | Opera originală |
| `hu` | te, the action noun on buttons | rész | évad | Szezon | Franchise | Eredeti mű |

## Settings

A source is a site or package stub reads or plays. On the cloud a site is signed in to and out of; with the extension
stub only connects to the browser's own session, so its words differ from signing in.

| | source | sign in, sign out | connect, disconnect (extension) | play order | merge order |
| --- | --- | --- | --- | --- | --- |
| `es-419` | fuente | Iniciar sesión, Cerrar sesión | Conectar, Desconectar | Orden de reproducción | Orden de fusión |
| `pt-BR` | fonte | Entrar, Sair | Conectar, Desconectar | Ordem de reprodução | Ordem de mesclagem |
| `fr` | source | Se connecter, Se déconnecter | Associer, Dissocier | Ordre de lecture | Ordre de fusion |
| `de` | Quelle | Anmelden, Abmelden | Verbinden, Trennen | Wiedergabereihenfolge | Reihenfolge beim Zusammenführen |
| `it` | fonte | Accedi, Esci | Collega, Scollega | Ordine di riproduzione | Ordine di unione |
| `ru` | источник | Войти, Выйти | Подключить, Отключить | Порядок воспроизведения | Порядок объединения |
| `ja` | ソース | サインイン, サインアウト | 接続, 接続解除 | 再生の順序 | 統合の順序 |
| `ko` | 소스 | 로그인, 로그아웃 | 연결, 연결 해제 | 재생 순서 | 병합 순서 |
| `zh-Hans` | 来源 | 登录, 退出登录 | 连接, 断开连接 | 播放顺序 | 合并顺序 |
| `zh-Hant` | 來源 | 登入, 登出 | 連線, 中斷連線 | 播放順序 | 合併順序 |
| `tr` | kaynak | Oturum aç, Oturumu kapat | Bağla, Bağlantıyı kes | Oynatma sırası | Birleştirme sırası |
| `pl` | źródło | Zaloguj się, Wyloguj się | Połącz, Rozłącz | Kolejność odtwarzania | Kolejność scalania |
| `ar` | مصدر | تسجيل الدخول, تسجيل الخروج | ربط, إلغاء الربط | ترتيب التشغيل | ترتيب الدمج |
| `he` | מקור | התחברות, התנתקות | קישור, ביטול קישור | סדר הפעלה | סדר מיזוג |
| `id` | sumber | Masuk, Keluar | Hubungkan, Putuskan | Urutan putar | Urutan penggabungan |
| `ms` | sumber | Log masuk, Log keluar | Sambung, Putuskan | Susunan main | Susunan gabungan |
| `vi` | nguồn | Đăng nhập, Đăng xuất | Kết nối, Ngắt kết nối | Thứ tự phát | Thứ tự hợp nhất |
| `th` | แหล่งที่มา | ลงชื่อเข้าใช้, ออกจากระบบ | เชื่อมต่อ, ยกเลิกการเชื่อมต่อ | ลำดับการเล่น | ลำดับการรวม |
| `hi` | सोर्स | साइन इन करें, साइन आउट करें | कनेक्ट करें, डिसकनेक्ट करें | चलाने का क्रम | मर्ज का क्रम |
| `uk` | джерело | Увійти, Вийти | Під’єднати, Від’єднати | Порядок відтворення | Порядок об’єднання |
| `nl` | bron | Inloggen, Uitloggen | Koppelen, Ontkoppelen | Afspeelvolgorde | Samenvoegvolgorde |
| `sv` | källa | Logga in, Logga ut | Anslut, Koppla från | Uppspelningsordning | Sammanslagningsordning |
| `cs` | zdroj | Přihlásit se, Odhlásit se | Připojit, Odpojit | Pořadí přehrávání | Pořadí slučování |
| `el` | πηγή | Σύνδεση, Αποσύνδεση | Συσχέτιση, Κατάργηση συσχέτισης | Σειρά αναπαραγωγής | Σειρά συγχώνευσης |
| `ro` | sursă | Conectați-vă, Deconectați-vă | Asociați, Disociați | Ordinea de redare | Ordinea de îmbinare |
| `hu` | forrás | Bejelentkezés, Kijelentkezés | Összekapcsolás, Leválasztás | Lejátszási sorrend | Egyesítési sorrend |

## Watching

| | Continue (resume watching) | Rewatch | Watched (how far) |
| --- | --- | --- | --- |
| `es-419` | Continuar | Volver a ver | Visto |
| `pt-BR` | Continuar | Assistir de novo | Assistido |
| `fr` | Reprendre | Revoir | Visionné |
| `de` | Weiterschauen | Erneut ansehen | Gesehen |
| `it` | Riprendi | Riguarda | Visto |
| `ru` | Продолжить | Пересмотреть | Просмотрено |
| `ja` | 続きから再生 | もう一度見る | 視聴進捗 |
| `ko` | 이어 보기 | 다시 보기 | 시청 진행률 |
| `zh-Hans` | 继续观看 | 重新观看 | 观看进度 |
| `zh-Hant` | 繼續觀看 | 重新觀看 | 觀看進度 |
| `tr` | Devam et | Yeniden izle | İzlendi |
| `pl` | Kontynuuj | Obejrzyj ponownie | Obejrzano |
| `ar` | متابعة | إعادة المشاهدة | المشاهَد |
| `he` | המשך צפייה | צפייה חוזרת | נצפו |
| `id` | Lanjutkan | Tonton ulang | Ditonton |
| `ms` | Sambung tonton | Tonton semula | Ditonton |
| `vi` | Xem tiếp | Xem lại | Đã xem |
| `th` | ดูต่อ | ดูอีกครั้ง | ดูแล้ว |
| `hi` | देखना जारी रखें | फिर से देखें | देखा गया |
| `uk` | Продовжити | Переглянути знову | Переглянуто |
| `nl` | Verder kijken | Opnieuw kijken | Bekeken |
| `sv` | Fortsätt titta | Titta igen | Sett |
| `cs` | Pokračovat | Zhlédnout znovu | Zhlédnuto |
| `el` | Συνέχιση | Ξαναδείτε το | Είδατε |
| `ro` | Continuați | Revedeți | Vizionat |
| `hu` | Folytatás | Újranézés | Megnézve |

## Watch page and players

A release is one of a source's files for an episode (a stream, a listing). The sign-in window is the one FKN opens,
the pop-up the browser's own. A source is named as in Settings: Browse sources is the same button. An episode's short
label, `E{number} - {title}`, keeps the mark streaming services write in the language (É, E), else the word. A
source card's languages are named by Intl, except Multiple languages (the tag `mul`), which Chrome leaves unnamed: a
noun phrase written in the case the language gives the names around it.

| | release | player | sign-in window | pop-up | Retry | `E{number} - {title}` | Multiple languages |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `es-419` | versión | reproductor | ventana de inicio de sesión | ventana emergente | Reintentar | `E{number} - {title}` | varios idiomas |
| `pt-BR` | versão | player | janela de login | pop-up | Tentar novamente | `E{number} - {title}` | vários idiomas |
| `fr` | version | lecteur | fenêtre de connexion | fenêtre pop-up | Réessayer | `É{number} - {title}` | plusieurs langues |
| `de` | Release | Player | Anmeldefenster | Pop-up | Erneut versuchen | `Folge {number} - {title}` | Mehrere Sprachen |
| `it` | versione | player | finestra di accesso | pop-up | Riprova | `E{number} - {title}` | più lingue |
| `ru` | релиз | плеер | окно входа | всплывающее окно | Повторить | `Серия {number} - {title}` | несколько языков |
| `ja` | リリース | プレーヤー | サインイン画面 | ポップアップ | 再試行 | `第{number}話 {title}` | 複数言語 |
| `ko` | 릴리스 | 플레이어 | 로그인 창 | 팝업 | 다시 시도 | `{number}화 {title}` | 여러 언어 |
| `zh-Hans` | 版本 | 播放器 | 登录窗口 | 弹出窗口 | 重试 | `第{number}集 {title}` | 多种语言 |
| `zh-Hant` | 版本 | 播放器 | 登入視窗 | 彈出式視窗 | 重試 | `第{number}集 {title}` | 多種語言 |
| `tr` | sürüm | oynatıcı | oturum açma penceresi | açılır pencere | Tekrar dene | `{number}. Bölüm - {title}` | Birden fazla dil |
| `pl` | wydanie | odtwarzacz | okno logowania | wyskakujące okno | Spróbuj ponownie | `Odc. {number} - {title}` | wiele języków |
| `ar` | إصدار | المشغّل | نافذة تسجيل الدخول | نافذة منبثقة | إعادة المحاولة | `الحلقة {number} - {title}` | لغات متعددة |
| `he` | גרסה | נגן | חלון ההתחברות | חלון קופץ | ניסיון חוזר | `פרק {number} - {title}` | מספר שפות |
| `id` | rilis | pemutar | jendela masuk | pop-up | Coba lagi | `E{number} - {title}` | beberapa bahasa |
| `ms` | keluaran | pemain | tetingkap log masuk | tetingkap timbul | Cuba lagi | `E{number} - {title}` | pelbagai bahasa |
| `vi` | bản phát hành | trình phát | cửa sổ đăng nhập | cửa sổ bật lên | Thử lại | `Tập {number} - {title}` | nhiều ngôn ngữ |
| `th` | รีลีส | เครื่องเล่น | หน้าต่างลงชื่อเข้าใช้ | ป๊อปอัป | ลองอีกครั้ง | `ตอนที่ {number} - {title}` | หลายภาษา |
| `hi` | रिलीज़ | प्लेयर | साइन इन विंडो | पॉप-अप | फिर से कोशिश करें | `एपिसोड {number} - {title}` | कई भाषाएं |
| `uk` | реліз | плеєр | вікно входу | спливне вікно | Повторити | `Серія {number} - {title}` | кілька мов |
| `nl` | release | speler | inlogvenster | pop-up | Opnieuw proberen | `Afl. {number} - {title}` | meerdere talen |
| `sv` | utgåva | spelare | inloggningsfönster | popup-fönster | Försök igen | `Avs. {number} - {title}` | flera språk |
| `cs` | vydání | přehrávač | přihlašovací okno | vyskakovací okno | Zkusit znovu | `{number}. díl - {title}` | více jazyků |
| `el` | έκδοση | πρόγραμμα αναπαραγωγής | παράθυρο σύνδεσης | αναδυόμενο παράθυρο | Επανάληψη | `Ε{number} - {title}` | πολλές γλώσσες |
| `ro` | versiune | player | fereastra de conectare | fereastră pop-up | Reîncercați | `E{number} - {title}` | mai multe limbi |
| `hu` | kiadás | lejátszó | bejelentkezési ablak | előugró ablak | Újra | `{number}. rész - {title}` | több nyelv |

## Watch party

A party is a few viewers watching together: the host steers, the others follow and may be given controls. A chat line
about a member's action is written by each viewer's app in its own language, from the action and its values, so it
names the member as `{member}` and the viewer by the `self` branch. Where a past tense would agree with the member's
gender (Russian, Polish), the line is the member and a noun: `{member}: пауза`. Korean writes `{member} 님이` and
`{track}(으)로`, whose particle no name changes. A host with no name is `host` as a label (a badge, who said a
line) and a message of its own as who did what a line says, which takes the article: `der Host`, `l’hôte`,
`el anfitrión`, `l’host`, `o anfitrião`. The grants' first row, All followers, shares the menu's width with six
controls, so it is one word where the language's phrase runs long: `Alle`, `Todos`, `Tous`, `Все`. Watch party is the
header's button, renamed from Watch together to take less room, so a language keeps whichever of the two is shorter:
`Watch-Party` in German, the words for watching together everywhere else.

| | Watch party | party | host | the others | Catch up | Follow playback |
| --- | --- | --- | --- | --- | --- | --- |
| `es-419` | Ver juntos | grupo | anfitrión | participantes | Sincronizar | Seguir la reproducción |
| `pt-BR` | Assistir juntos | grupo | anfitrião | participantes | Sincronizar | Acompanhar a reprodução |
| `fr` | Regarder ensemble | groupe | hôte | participants | Rattraper | Suivre la lecture |
| `de` | Watch-Party | Party | Host | Teilnehmende | Aufholen | Wiedergabe folgen |
| `it` | Guarda insieme | gruppo | host | partecipanti | Sincronizza | Segui la riproduzione |
| `ru` | Смотреть вместе | комната | ведущий | участники | Догнать | Следовать за воспроизведением |
| `ja` | 一緒に見る | パーティー | ホスト | 参加者 | 追いつく | ホストの再生に合わせる |
| `ko` | 함께 보기 | 파티 | 호스트 | 참여자 | 따라잡기 | 호스트 재생 따라가기 |
| `zh-Hans` | 一起看 | 派对 | 主持人 | 成员 | 同步进度 | 跟随主持人播放 |
| `zh-Hant` | 一起看 | 派對 | 主持人 | 成員 | 同步進度 | 跟隨主持人播放 |
| `tr` | Birlikte izle | parti | ev sahibi | katılımcılar | Eşitle | Oynatmayı takip et |
| `pl` | Oglądaj razem | sesja | prowadzący | uczestnicy | Synchronizuj | Śledź odtwarzanie |
| `ar` | مشاهدة جماعية | مجموعة | مضيف | المشاركون | مزامنة | متابعة التشغيل |
| `he` | צפייה משותפת | קבוצה | מארח | משתתפים | סנכרון | מעקב אחר ההפעלה |
| `id` | Tonton bersama | grup | host | peserta | Sinkronkan | Ikuti pemutaran |
| `ms` | Tonton bersama | kumpulan | hos | peserta | Segerakkan | Ikut main balik |
| `vi` | Xem chung | nhóm | chủ phòng | thành viên | Bắt kịp | Theo dõi phát |
| `th` | ดูด้วยกัน | ปาร์ตี้ | โฮสต์ | ผู้ร่วมชม | ตามให้ทัน | เล่นตามโฮสต์ |
| `hi` | साथ देखें | पार्टी | होस्ट | सदस्य | सिंक करें | होस्ट के साथ चलाएं |
| `uk` | Дивитися разом | кімната | ведучий | учасники | Наздогнати | Стежити за відтворенням |
| `nl` | Samen kijken | groep | host | deelnemers | Inhalen | Afspelen volgen |
| `sv` | Titta tillsammans | grupp | värd | deltagare | Kom ikapp | Följ uppspelningen |
| `cs` | Sledovat společně | skupina | hostitel | účastníci | Dohnat | Sledovat přehrávání |
| `el` | Κοινή προβολή | ομάδα | οικοδεσπότης | συμμετέχοντες | Συγχρονισμός | Ακολούθηση αναπαραγωγής |
| `ro` | Vizionare împreună | grup | gazdă | participanți | Recuperați | Urmăriți redarea |
| `hu` | Közös nézés | csoport | házigazda | résztvevők | Felzárkózás | Lejátszás követése |

## Header and search

The four sites are named by what they keep, the words of home's category tabs and the search page's Category: Movies,
Series (TV shows), Anime, and All for stub.fkn.app. A season and its year (`Fall 2026`) and every year's season (`Fall seasons`) are a
message per season, never a season name joined to a year, so each language orders and builds them its own way
(`2026年秋`, `Herbstsaisons`). Genres keep the word the language's own streaming sites use; AniList's anime words stay
as fans write them where the language has none (Ecchi, Mahou Shoujo, Mecha). The FKN account's Disconnect is its own
message, as French says `Se déconnecter` where the extension's `Dissocier` would not fit an account. On a 390 px phone
the search page's title field is half the width, and a field clips its placeholder silently, so `Any title` is a word or
two (`Titel`, `タイトル`). The genre picker's filter box holds 11 Japanese characters at most (`ジャンル・タグ絞り込み`).
A card's tag names one title, Movie or Series, so its Series is singular where the tabs' is plural (`Série`, `Сериал`,
`Dizi`), and covers anime too: `シリーズ`, `시리즈` and `剧集` rather than the tabs' TV words.

| | search | Series (TV shows) | filter, clear filters | Any (nothing picked) | airing status |
| --- | --- | --- | --- | --- | --- |
| `es-419` | Buscar | Series | Filtrar, Borrar filtros | Cualquiera | Estado de emisión |
| `pt-BR` | Buscar | Séries | Filtrar, Limpar filtros | Qualquer | Status de exibição |
| `fr` | Rechercher | Séries | Filtrer, Effacer les filtres | Tous | Statut de diffusion |
| `de` | Suche | Serien | filtern, Filter zurücksetzen | Beliebig | Sendestatus |
| `it` | Cerca | Serie | Filtra, Cancella filtri | Qualsiasi | Stato di trasmissione |
| `ru` | Поиск | Сериалы | Фильтр, Сбросить фильтры | Любой | Статус выхода |
| `ja` | 検索 | テレビ番組 | 絞り込む, フィルターをクリア | 指定なし | 放送状況 |
| `ko` | 검색 | TV 시리즈 | 필터, 필터 초기화 | 전체 | 방영 상태 |
| `zh-Hans` | 搜索 | 电视剧 | 筛选, 清除筛选 | 不限 | 播出状态 |
| `zh-Hant` | 搜尋 | 影集 | 篩選, 清除篩選 | 不限 | 播出狀態 |
| `tr` | Ara | Diziler | filtrele, Filtreleri temizle | Tümü | Yayın durumu |
| `pl` | Szukaj | Seriale | Filtruj, Wyczyść filtry | Dowolne | Status emisji |
| `ar` | بحث | مسلسلات | تصفية, مسح عوامل التصفية | الكل | حالة العرض |
| `he` | חיפוש | סדרות | סינון, ניקוי המסננים | הכול | סטטוס שידור |
| `id` | Cari | Serial | Filter, Hapus filter | Semua | Status tayang |
| `ms` | Cari | Siri | Tapis, Kosongkan penapis | Semua | Status siaran |
| `vi` | Tìm kiếm | Phim bộ | Lọc, Xóa bộ lọc | Bất kỳ | Tình trạng phát sóng |
| `th` | ค้นหา | ซีรีส์ | กรอง, ล้างตัวกรอง | ทั้งหมด | สถานะการฉาย |
| `hi` | खोजें | सीरीज़ | फ़िल्टर करें, फ़िल्टर हटाएं | कोई भी | प्रसारण की स्थिति |
| `uk` | Пошук | Серіали | Фільтр, Скинути фільтри | Будь-який | Статус виходу |
| `nl` | Zoeken | Series | Filteren, Filters wissen | Alle | Uitzendstatus |
| `sv` | Sök | Serier | Filtrera, Rensa filter | Alla | Sändningsstatus |
| `cs` | Hledat | Seriály | Filtrovat, Vymazat filtry | Libovolné | Stav vysílání |
| `el` | Αναζήτηση | Σειρές | Φιλτράρισμα, Απαλοιφή φίλτρων | Οποιοδήποτε | Κατάσταση προβολής |
| `ro` | Căutați | Seriale | Filtrați, Ștergeți filtrele | Oricare | Stare difuzare |
| `hu` | Keresés | Sorozatok | Szűrés, Szűrők törlése | Bármelyik | Vetítési állapot |

## Tracking

A tracker is a site that keeps the viewer's list (AniList, MyAnimeList, Crunchyroll, Stub), each list holding an entry
per title with a status, a progress and a score. The six statuses are the list's own words, also inside MyAnimeList's
`it as {status, select, ...}`, which reads `the status Watching` in most languages. A tracker that did not save is
named without a verb agreeing with it in Russian and Polish (`Не удалось сохранить в {name}`, `Nie zapisano w
{name}`), since the name's gender is unknown; Korean puts a particle that follows the word before it inside each select
branch (`{kind, select, removal {삭제를} other {저장을}}`). A site's own words in `{said}` and `{error}` come as the site
wrote them. `MyAnimeList shows {shown}` lists messages of their own (the status, `{progress}` episodes, the score or
`no score`), so where the verb would ask a case of them or a negation of itself it ends in a colon and each item reads as
a label (Russian `показывает: 1 серия, оценка 7 / 10`, French `affiche : aucune note`); German and Polish write every
item in the accusative their verb asks. A film's `Watched` toggle sits beside the status and is on exactly when it reads
Completed, so the two are different words (Russian `Смотрели` and `Просмотрено`, Polish `Widziane` and `Obejrzane`).
The status select beside the score is as wide as English `Plan to watch` in Montserrat, 14rem, so `Add to list` and every
status fit it: `Add to list` is the verb alone where the phrase runs longer (`Ajouter`, `Hinzufügen`, `Добавить`), and a
status takes a shorter form (`Erneut sehen`, `Beendet`, `В планах`). German keeps `Abgeschlossen` for an airing
status. Montserrat has no Greek, so Greek statuses are drawn in the system's font, DejaVu Sans on GitHub's runner, and
are short first-person phrases (`Το τελείωσα`, `Το παράτησα`), quoted in a sentence (`ως «Το τελείωσα»`).

| | tracker | list, entry | score | Watching | Rewatching | Plan to watch | Completed | Paused | Dropped | Quick tracking |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `es-419` | rastreador | lista, entrada | puntuación | Viendo | Reviendo | Por ver | Completado | En pausa | Abandonado | Seguimiento rápido |
| `pt-BR` | rastreador | lista, entrada | nota | Assistindo | Revendo | Para assistir | Completo | Pausado | Abandonado | Acompanhamento rápido |
| `fr` | tracker | liste, entrée | note | En cours | Revisionnage | À voir | Terminé | En pause | Abandonné | Suivi rapide |
| `de` | Tracker | Liste, Eintrag | Bewertung | Am Schauen | Erneut sehen | Geplant | Beendet | Pausiert | Abgebrochen | Schnelles Tracking |
| `it` | tracker | lista, voce | voto | In corso | Rivedendo | Da vedere | Completato | In pausa | Abbandonato | Monitoraggio rapido |
| `ru` | трекер | список, запись | оценка | Смотрю | Пересмотр | В планах | Просмотрено | Отложено | Брошено | Быстрое отслеживание |
| `ja` | トラッカー | リスト、エントリー | スコア | 視聴中 | 再視聴中 | 視聴予定 | 視聴完了 | 一時停止中 | 視聴中止 | クイック記録 |
| `ko` | 트래커 | 목록, 항목 | 점수 | 보는 중 | 다시 보는 중 | 볼 예정 | 완료 | 일시 중지 | 중단 | 빠른 기록 |
| `zh-Hans` | 追踪器 | 列表、条目 | 评分 | 在看 | 重看中 | 想看 | 看过 | 搁置 | 抛弃 | 快速记录 |
| `zh-Hant` | 追蹤器 | 清單、項目 | 評分 | 在看 | 重看中 | 想看 | 看過 | 擱置 | 拋棄 | 快速記錄 |
| `tr` | takip aracı | liste, kayıt | puan | İzleniyor | Yine izleniyor | İzlenecek | Tamamlandı | Ara verildi | Bırakıldı | Hızlı takip |
| `pl` | tracker | lista, wpis | ocena | Oglądam | Powtórka | Planuję | Obejrzane | Wstrzymane | Porzucone | Szybkie śledzenie |
| `ar` | متتبع | قائمة, إدخال | تقييم | أشاهده | أعيد مشاهدته | سأشاهده | مكتمل | متوقف مؤقتًا | متروك | تتبع سريع |
| `he` | כלי מעקב | רשימה, רשומה | ציון | בצפייה | צפייה חוזרת | מתוכנן | הושלם | מושהה | ננטש | מעקב מהיר |
| `id` | pelacak | daftar, entri | skor | Menonton | Ditonton ulang | Akan ditonton | Selesai | Ditunda | Berhenti | Pelacakan cepat |
| `ms` | penjejak | senarai, entri | skor | Menonton | Tonton semula | Akan ditonton | Selesai | Ditangguhkan | Digugurkan | Penjejakan pantas |
| `vi` | trình theo dõi | danh sách, mục | điểm | Đang xem | Đang xem lại | Dự định xem | Đã xem xong | Tạm dừng | Bỏ dở | Theo dõi nhanh |
| `th` | ตัวติดตาม | รายการ | คะแนน | กำลังดู | ดูซ้ำ | วางแผนจะดู | ดูจบแล้ว | พักไว้ | เลิกดู | ติดตามด่วน |
| `hi` | ट्रैकर | लिस्ट, एंट्री | स्कोर | देख रहे हैं | फिर से देख रहे हैं | देखने की योजना | पूरा हुआ | रुका हुआ | छोड़ दिया | क्विक ट्रैकिंग |
| `uk` | трекер | список, запис | оцінка | Дивлюся | Переглядаю | У планах | Переглянуто | Відкладено | Покинуто | Швидке відстеження |
| `nl` | tracker | lijst, item | score | Aan het kijken | Herbekijken | Wil ik zien | Voltooid | Gepauzeerd | Gestopt | Snel bijhouden |
| `sv` | tracker | lista, post | betyg | Tittar | Tittar om | Planerad | Klar | Pausad | Avbruten | Snabbspårning |
| `cs` | tracker | seznam, záznam | hodnocení | Sleduji | Znovu sleduji | Plánuji | Dokončeno | Pozastaveno | Zahozeno | Rychlé sledování |
| `el` | tracker | λίστα, καταχώριση | βαθμολογία | Το βλέπω | Το ξαναβλέπω | Θα το δω | Το τελείωσα | Σε παύση | Το παράτησα | Γρήγορη καταγραφή |
| `ro` | tracker | listă, intrare | scor | În curs | Revizionare | De văzut | Terminat | În pauză | Abandonat | Urmărire rapidă |
| `hu` | tracker | lista, bejegyzés | pontszám | Nézem | Újranézem | Tervezem | Befejezve | Szüneteltetve | Abbahagyva | Gyors követés |

A book's list (a manga list) names its statuses as a reader's, with Paused as above, and counts chapters, a light
novel's row its volumes. Each status is a message of its own (`Completed#book list status`), since a language words a
finished book apart from a finished show. A one-shot's Read toggle sits beside the status and is on exactly when it reads
Completed, so the two are different words, as a film's Watched is.

| | Reading | Rereading | Plan to read | Completed | Dropped | chapter | volume | Read (a one-shot's toggle) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `es-419` | Leyendo | Releyendo | Por leer | Completado | Abandonado | capítulo | tomo | Leído |
| `pt-BR` | Lendo | Relendo | Para ler | Completo | Abandonado | capítulo | volume | Lido |
| `fr` | En cours | Relecture | À lire | Terminé | Abandonné | chapitre | tome | Lu |
| `de` | Am Lesen | Erneut lesen | Geplant | Beendet | Abgebrochen | Kapitel | Band | Gelesen |
| `it` | In corso | Rileggendo | Da leggere | Completato | Abbandonato | capitolo | volume | Letto |
| `ru` | Читаю | Перечитываю | В планах | Прочитано | Брошено | глава | том | Читали |
| `ja` | 読書中 | 再読中 | 読書予定 | 読了 | 読書中止 | 話 | 巻 | 既読 |
| `ko` | 읽는 중 | 다시 읽는 중 | 읽을 예정 | 완료 | 중단 | 화 | 권 | 읽음 |
| `zh-Hans` | 在读 | 重读中 | 想读 | 读过 | 抛弃 | 话 | 卷 | 已读 |
| `zh-Hant` | 在讀 | 重讀中 | 想讀 | 讀過 | 拋棄 | 話 | 卷 | 已讀 |
| `tr` | Okunuyor | Yine okunuyor | Okunacak | Tamamlandı | Bırakıldı | bölüm | cilt | Okundu |
| `pl` | Czytam | Czytam ponownie | Planuję | Przeczytane | Porzucone | rozdział | tom | Przeczytano |
| `ar` | أقرؤه | أعيد قراءته | سأقرؤه | مكتمل | متروك | فصل | مجلد | تمت القراءة |
| `he` | בקריאה | קריאה חוזרת | מתוכנן | הושלם | ננטש | פרק | כרך | נקרא |
| `id` | Membaca | Dibaca ulang | Akan dibaca | Selesai | Berhenti | bab | volume | Sudah dibaca |
| `ms` | Membaca | Baca semula | Akan dibaca | Selesai | Digugurkan | bab | jilid | Sudah dibaca |
| `vi` | Đang đọc | Đang đọc lại | Dự định đọc | Đã đọc xong | Bỏ dở | chương | tập | Đã đọc |
| `th` | กำลังอ่าน | อ่านซ้ำ | วางแผนจะอ่าน | อ่านจบแล้ว | เลิกอ่าน | ตอน | เล่ม | อ่านแล้ว |
| `hi` | पढ़ रहे हैं | फिर से पढ़ रहे हैं | पढ़ने की योजना | पूरा हुआ | छोड़ दिया | चैप्टर | वॉल्यूम | पढ़ लिया |
| `uk` | Читаю | Перечитую | У планах | Прочитано | Покинуто | розділ | том | Читали |
| `nl` | Aan het lezen | Herlezen | Wil ik lezen | Voltooid | Gestopt | hoofdstuk | deel | Gelezen |
| `sv` | Läser | Läser om | Planerad | Klar | Avbruten | kapitel | volym | Läst |
| `cs` | Čtu | Znovu čtu | Plánuji | Dokončeno | Zahozeno | kapitola | svazek | Přečteno |
| `el` | Το διαβάζω | Το ξαναδιαβάζω | Θα το διαβάσω | Το τελείωσα | Το παράτησα | κεφάλαιο | τόμος | Το διάβασα |
| `ro` | În curs | Recitire | De citit | Terminat | Abandonat | capitol | volum | Citit |
| `hu` | Olvasom | Újraolvasom | Tervezem | Befejezve | Abbahagyva | fejezet | kötet | Elolvasva |

My list holding both a show and a book has a control of what it lists, `All`, `Watch list` and `Read list` (the works
watched and the works read, the owner's words of 2026-12-09), each with its count. Below 560 px the control has a whole
line under the heading and the layout toggle, and a language says list where its words fit that line on a 360 px phone
with lists of hundreds (Montserrat at 13 px, 330 px for `All 412`, `Watch list 268` and `Read list 144`); where they do
not, it keeps a noun for the watching and the reading (`Просмотр`, `視聴`) or for the works watched and read (`Vídeos`,
`Lectures`). Never a verb, nor a past participle as a one-shot's Read toggle, nor words that read as a status the tabs
under it name: `Para ler` is pt-BR's Plan to read, and `Para ver`, `Liste à lire`, `Ke čtení` and `לקריאה` read as Plan
to watch or Plan to read too. Under `All` the tabs name a status in words that fit a show and a book alike, a message of
their own (`Completed#list status, watched or read`) where a language words them apart (Russian `Завершено` for
`Просмотрено` and `Прочитано`); Paused is shared as above. Under `Watch list` the tabs read the video words, under
`Read list` the book words.

| | Watch list | Read list | In progress | Planned | Completed | Dropped |
| --- | --- | --- | --- | --- | --- | --- |
| `es-419` | Videos | Lecturas | En curso | Planeado | Completado | Abandonado |
| `pt-BR` | Vídeos | Leituras | Em andamento | Planejado | Completo | Abandonado |
| `fr` | Vidéos | Lectures | En cours | Prévu | Terminé | Abandonné |
| `de` | Watchlist | Leseliste | Angefangen | Geplant | Beendet | Abgebrochen |
| `it` | Visione | Lettura | In corso | In programma | Completato | Abbandonato |
| `ru` | Просмотр | Чтение | В процессе | В планах | Завершено | Брошено |
| `ja` | 視聴 | 読書 | 進行中 | 予定 | 完了 | 中止 |
| `ko` | 시청 목록 | 독서 목록 | 진행 중 | 예정 | 완료 | 중단 |
| `zh-Hans` | 观看列表 | 阅读列表 | 进行中 | 计划中 | 已完成 | 已放弃 |
| `zh-Hant` | 觀看清單 | 閱讀清單 | 進行中 | 計畫中 | 已完成 | 已放棄 |
| `tr` | İzleme | Okuma | Devam ediyor | Planlandı | Tamamlandı | Bırakıldı |
| `pl` | Wideo | Lektura | W trakcie | Planuję | Ukończone | Porzucone |
| `ar` | قائمة المشاهدة | قائمة القراءة | قيد المتابعة | في الخطة | مكتمل | متروك |
| `he` | צפייה | קריאה | בתהליך | מתוכנן | הושלם | ננטש |
| `id` | Tontonan | Bacaan | Sedang diikuti | Direncanakan | Selesai | Berhenti |
| `ms` | Tontonan | Bacaan | Sedang diikuti | Dirancang | Selesai | Digugurkan |
| `vi` | Phim | Truyện | Đang theo dõi | Dự định | Đã xong | Bỏ dở |
| `th` | รายการดู | รายการอ่าน | กำลังติดตาม | วางแผนไว้ | จบแล้ว | เลิกแล้ว |
| `hi` | देखने की लिस्ट | पढ़ने की लिस्ट | जारी है | योजना में | पूरा हुआ | छोड़ दिया |
| `uk` | Перегляд | Читання | У процесі | У планах | Завершено | Покинуто |
| `nl` | Kijklijst | Leeslijst | Bezig | Gepland | Voltooid | Gestopt |
| `sv` | Tittlista | Läslista | Pågående | Planerad | Klar | Avbruten |
| `cs` | Sledování | Četba | Probíhá | Plánuji | Dokončeno | Zahozeno |
| `el` | Προβολή | Ανάγνωση | Σε εξέλιξη | Στα σχέδια | Το τελείωσα | Το παράτησα |
| `ro` | Vizionare | Lectură | În curs | Planificat | Terminat | Abandonat |
| `hu` | Nézés | Olvasás | Folyamatban | Tervezem | Befejezve | Abbahagyva |

## A book's page

A book (a manga, a webtoon, a light novel, a one-shot) is counted in chapters and volumes, as its tracker's list counts
chapters above, and is published where a video airs: its status is a publishing status, `Published` labels its dates,
and Cancelled and Hiatus are the airing status's own words. Its big button reads `Read#start reading` where a video's
reads Play, and `Read on {name}` is the button's tooltip, the reader's name in `{name}` as `Watch on {name}` names a
site. Webtoon is the word readers of the language use for a Korean or Chinese comic read in a vertical strip.

| | Chapters | Volumes | Published | Publishing | Finished (publishing) | Not yet published (publishing) | Read on {name} | Webtoon |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `es-419` | Capítulos | Tomos | Publicación | En publicación | Finalizado | Aún no publicado | Leer en {name} | Webtoon |
| `pt-BR` | Capítulos | Volumes | Publicação | Em publicação | Finalizado | Ainda não publicado | Ler em {name} | Webtoon |
| `fr` | Chapitres | Tomes | Publication | En cours | Terminé | Pas encore publié | Lire sur {name} | Webtoon |
| `de` | Kapitel | Bände | Erschienen | Erscheint | Abgeschlossen | Noch nicht erschienen | Auf {name} lesen | Webtoon |
| `it` | Capitoli | Volumi | Pubblicazione | In corso | Concluso | Non ancora pubblicato | Leggi su {name} | Webtoon |
| `ru` | Главы | Тома | Выпуск | Выпускается | Завершено | Ещё не издано | Читать на {name} | Вебтун |
| `ja` | 話数 | 巻数 | 連載・刊行 | 連載中 | 完結 | 刊行前 | {name} で読む | ウェブトゥーン |
| `ko` | 화수 | 권수 | 연재 | 연재 중 | 완결 | 연재 예정 | {name}에서 읽기 | 웹툰 |
| `zh-Hans` | 话数 | 卷数 | 连载 | 连载中 | 已完结 | 未发行 | 在 {name} 阅读 | 条漫 |
| `zh-Hant` | 話數 | 卷數 | 連載 | 連載中 | 已完結 | 未發行 | 在 {name} 閱讀 | 條漫 |
| `tr` | Bölümler | Ciltler | Yayımlanma | Yayımlanıyor | Tamamlandı | Henüz yayımlanmadı | {name} üzerinde oku | Webtoon |
| `pl` | Rozdziały | Tomy | Wydawanie | Wydawane | Zakończone | Jeszcze nie wydane | Czytaj w serwisie {name} | Webtoon |
| `ar` | الفصول | المجلدات | تاريخ النشر | يُنشر حاليًا | اكتمل | لم يُنشر بعد | اقرأ على {name} | ويبتون |
| `he` | פרקים | כרכים | פורסם | מתפרסם | הושלם | טרם פורסם | קריאה ב-{name} | וובטון |
| `id` | Bab | Volume | Terbit | Sedang terbit | Tamat | Belum terbit | Baca di {name} | Webtoon |
| `ms` | Bab | Jilid | Diterbitkan | Sedang diterbitkan | Tamat | Belum diterbitkan | Baca di {name} | Webtoon |
| `vi` | Chương | Tập | Phát hành | Đang phát hành | Đã hoàn thành | Chưa phát hành | Đọc trên {name} | Webtoon |
| `th` | ตอน | เล่ม | ตีพิมพ์ | กำลังตีพิมพ์ | จบแล้ว | ยังไม่ตีพิมพ์ | อ่านที่ {name} | เว็บตูน |
| `hi` | चैप्टर | वॉल्यूम | प्रकाशन | प्रकाशित हो रहा है | पूरा हो चुका | अभी प्रकाशित नहीं हुआ | {name} पर पढ़ें | वेबटून |
| `uk` | Розділи | Томи | Видання | Видається | Завершено | Ще не видано | Читати на {name} | Вебтун |
| `nl` | Hoofdstukken | Delen | Verschenen | Verschijnt | Afgerond | Nog niet verschenen | Lezen op {name} | Webtoon |
| `sv` | Kapitel | Volymer | Utgiven | Ges ut | Avslutad | Inte utgiven än | Läs på {name} | Webtoon |
| `cs` | Kapitoly | Svazky | Vydáváno | Vychází | Dokončeno | Zatím nevydáno | Číst na {name} | Webtoon |
| `el` | Κεφάλαια | Τόμοι | Έκδοση | Εκδίδεται | Ολοκληρώθηκε | Δεν έχει εκδοθεί ακόμη | Ανάγνωση στο {name} | Webtoon |
| `ro` | Capitole | Volume | Publicat | În curs de publicare | Încheiat | Încă nepublicat | Citiți pe {name} | Webtoon |
| `hu` | Fejezetek | Kötetek | Megjelenés | Megjelenés alatt | Befejeződött | Még nem jelent meg | Olvasd itt: {name} | Webtoon |

The big button turns `Continue#resume reading` once a chapter is read and `Reread` once the book is completed, as Play
turns Continue and Rewatch above: the word the language gives the video, with its verb of reading where that word names
watching (`Weiterlesen` for `Weiterschauen`, `続きから読む` for `続きから再生`), and the same word where it names neither
(`Continuar`, `Продолжить`).

| | Continue (resume reading) | Reread |
| --- | --- | --- |
| `es-419` | Continuar | Volver a leer |
| `pt-BR` | Continuar | Ler de novo |
| `fr` | Reprendre | Relire |
| `de` | Weiterlesen | Noch einmal lesen |
| `it` | Riprendi | Rileggi |
| `ru` | Продолжить | Перечитать |
| `ja` | 続きから読む | もう一度読む |
| `ko` | 이어 읽기 | 다시 읽기 |
| `zh-Hans` | 继续阅读 | 重新阅读 |
| `zh-Hant` | 繼續閱讀 | 重新閱讀 |
| `tr` | Devam et | Yeniden oku |
| `pl` | Kontynuuj | Przeczytaj ponownie |
| `ar` | متابعة | إعادة القراءة |
| `he` | המשך קריאה | קריאה חוזרת |
| `id` | Lanjutkan | Baca ulang |
| `ms` | Sambung baca | Baca semula |
| `vi` | Đọc tiếp | Đọc lại |
| `th` | อ่านต่อ | อ่านอีกครั้ง |
| `hi` | पढ़ना जारी रखें | फिर से पढ़ें |
| `uk` | Продовжити | Перечитати |
| `nl` | Verder lezen | Opnieuw lezen |
| `sv` | Fortsätt läsa | Läs igen |
| `cs` | Pokračovat | Přečíst znovu |
| `el` | Συνέχιση | Ξαναδιαβάστε το |
| `ro` | Continuați | Recitiți |
| `hu` | Folytatás | Újraolvasás |

A book's chapter list heads its rows `Chapters#list heading`, a list's name where `Chapters` is a count (`話数`,
`화수`, `话数`): `話一覧`, `회차`, `章节`. A row's `Ch {number}` is the short mark the language's manga sites write, or the
word where they write none shorter; a row with no number is `Special#a chapter with no number`, a chapter's word where
`Special` names an episode or a show (`فصل خاص`, `Rozdz. specjalny`, `Экстра`, `특별편`). The heading's control picks `Compact` or
`Normal` rows, words agreeing with the language's word for a layout. Past seven pages, `Chapter#jump to` labels the box a
chapter's number is typed in, as `Episode` labels an episode list's (`話数`, `회차`, `话数`, as `集数` does). `Read on {name} in {language}` names a platform in
another language than the viewer's, Intl's name for it in parentheses where the words around it would ask a case of it
(`Auf {name} lesen ({language})`, `Читать на {name} ({language})`).

| | Chapters (list heading) | Ch {number} | Special (a chapter) | Compact | Normal |
| --- | --- | --- | --- | --- | --- |
| `es-419` | Capítulos | Cap. {number} | Especial | Compacta | Normal |
| `pt-BR` | Capítulos | Cap. {number} | Especial | Compacto | Normal |
| `fr` | Chapitres | Chap. {number} | Spécial | Compact | Normal |
| `de` | Kapitel | Kap. {number} | Special | Kompakt | Normal |
| `it` | Capitoli | Cap. {number} | Speciale | Compatta | Normale |
| `ru` | Главы | Гл. {number} | Экстра | Компактный | Обычный |
| `ja` | 話一覧 | 第{number}話 | 特別編 | コンパクト | 標準 |
| `ko` | 회차 | {number}화 | 특별편 | 컴팩트 | 기본 |
| `zh-Hans` | 章节 | 第{number}话 | 特别篇 | 紧凑 | 标准 |
| `zh-Hant` | 章節 | 第{number}話 | 特別篇 | 緊湊 | 標準 |
| `tr` | Bölümler | {number}. Bölüm | Özel bölüm | Kompakt | Normal |
| `pl` | Rozdziały | Rozdz. {number} | Rozdz. specjalny | Kompaktowy | Normalny |
| `ar` | الفصول | الفصل {number} | فصل خاص | مضغوط | عادي |
| `he` | פרקים | פרק {number} | פרק מיוחד | דחוסה | רגילה |
| `id` | Bab | Bab {number} | Spesial | Ringkas | Normal |
| `ms` | Bab | Bab {number} | Istimewa | Padat | Biasa |
| `vi` | Chương | Chương {number} | Đặc biệt | Thu gọn | Bình thường |
| `th` | ตอน | ตอนที่ {number} | ตอนพิเศษ | แบบกะทัดรัด | แบบปกติ |
| `hi` | चैप्टर | चैप्टर {number} | स्पेशल | कॉम्पैक्ट | सामान्य |
| `uk` | Розділи | Розд. {number} | Екстра | Компактний | Звичайний |
| `nl` | Hoofdstukken | Hfst. {number} | Special | Compact | Normaal |
| `sv` | Kapitel | Kap. {number} | Special | Kompakt | Normal |
| `cs` | Kapitoly | Kap. {number} | Speciál | Kompaktní | Normální |
| `el` | Κεφάλαια | Κεφ. {number} | Ειδικό | Συμπαγής | Κανονική |
| `ro` | Capitole | Cap. {number} | Special | Compact | Normal |
| `hu` | Fejezetek | {number}. fej. | Különkiadás | Kompakt | Normál |

Home's Reads tab, on stub.fkn.app, comes after Movies in the plural the other tabs use, and names at once every work
one reads, a noun for the things read and never a verb (the owner's word, 2026-12-09): a manga, a webtoon and a
one-shot, and no novel, which stub lists nowhere for now. `Popular reads` is its row, written as `Popular movies` and
`Popular shows` are. The search page's Format names a book by the words its relations already use (`Manga`, `One Shot`),
and its status by the publishing words above; `Light Novel` names a novel among a work's relations. `Continue reading`
heads home's row of the books being read as `Continue watching` heads the shows', in its words with the verb of reading
(`Weiterlesen` for `Weiterschauen`, `Продолжить чтение` for `Продолжить просмотр`, `继续阅读` for `继续观看`).

| | Reads (home's tab) | Popular reads | Manga | Light Novel | One Shot |
| --- | --- | --- | --- | --- | --- |
| `es-419` | Lecturas | Lecturas populares | Manga | Novela ligera | One shot |
| `pt-BR` | Leituras | Leituras populares | Mangá | Light novel | One-shot |
| `fr` | Lectures | Lectures populaires | Manga | Light novel | One shot |
| `de` | Lesestoff | Beliebter Lesestoff | Manga | Light Novel | One-Shot |
| `it` | Letture | Letture popolari | Manga | Light novel | One shot |
| `ru` | Чтение | Популярное чтение | Манга | Ранобэ | Ваншот |
| `ja` | 読み物 | 人気の読み物 | 漫画 | ライトノベル | 読み切り |
| `ko` | 읽을거리 | 인기 읽을거리 | 만화 | 라이트 노벨 | 단편 |
| `zh-Hans` | 读物 | 热门读物 | 漫画 | 轻小说 | 短篇 |
| `zh-Hant` | 讀物 | 熱門讀物 | 漫畫 | 輕小說 | 短篇 |
| `tr` | Okumalar | Popüler okumalar | Manga | Light novel | Tek bölümlük |
| `pl` | Lektury | Popularne lektury | Manga | Light novel | One-shot |
| `ar` | قراءات | قراءات رائجة | مانغا | رواية خفيفة | قصة قصيرة |
| `he` | חומרי קריאה | חומרי קריאה פופולריים | מנגה | לייט נובל | וואן שוט |
| `id` | Bacaan | Bacaan populer | Manga | Light novel | One shot |
| `ms` | Bacaan | Bacaan popular | Manga | Light novel | One shot |
| `vi` | Truyện | Truyện nổi bật | Manga | Light novel | One shot |
| `th` | เรื่องอ่าน | เรื่องอ่านยอดนิยม | มังงะ | ไลต์โนเวล | วันช็อต |
| `hi` | पठन सामग्री | लोकप्रिय पठन सामग्री | मांगा | लाइट नॉवल | वन शॉट |
| `uk` | Читання | Популярне читання | Манга | Ранобе | Ваншот |
| `nl` | Leesvoer | Populair leesvoer | Manga | Light novel | One-shot |
| `sv` | Läsning | Populär läsning | Manga | Light novel | One shot |
| `cs` | Četba | Oblíbená četba | Manga | Light novel | One shot |
| `el` | Αναγνώσματα | Δημοφιλή αναγνώσματα | Manga | Light novel | One shot |
| `ro` | Lecturi | Lecturi populare | Manga | Light novel | One shot |
| `hu` | Olvasnivalók | Népszerű olvasnivalók | Manga | Light novel | One shot |

## Posting to Social

Under Post to FKN Social in Settings, a switch per category names the kinds of title posted: Anime, Series and Movies are
the category tabs' own words, and Manga and Webtoons the plural of the format words above, which home may reuse as
tabs. A novel is posted under none, since stub lists no novel for now (the owner's answer of 2026-12-09).
`Never post titles tagged` labels the search page's genre and tag picker over genres and tags never posted, a label and
no sentence where a language has no short one (`投稿しないジャンル・タグ`). `None` is what that
picker reads while nothing is picked, where the search page's reads Any. `18+` is the picker's first entry, every title
AniList marks adult, in the mark the language's own sites use for adult content (`Ab 18`, `18禁`, `성인`, `+18`).
`Adult` is never shown: it is what a search in the picker finds that entry by, beside the English Adult, so it is the
word a viewer types for adult content (`Erwachsene`, `アダルト`, `成人`).

| | Manga (category) | Webtoons | Never post titles tagged | None | 18+ | Adult (searched) |
| --- | --- | --- | --- | --- | --- | --- |
| `es-419` | Manga | Webtoons | Nunca publicar títulos con estas etiquetas | Ninguno | +18 | Adulto |
| `pt-BR` | Mangás | Webtoons | Nunca publicar títulos com estas tags | Nenhum | +18 | Adulto |
| `fr` | Mangas | Webtoons | Ne jamais publier les titres avec ces tags | Aucun | 18+ | Adulte |
| `de` | Manga | Webtoons | Titel mit diesen Tags nie posten | Keine | Ab 18 | Erwachsene |
| `it` | Manga | Webtoon | Non pubblicare mai titoli con questi tag | Nessuno | 18+ | Adulti |
| `ru` | Манга | Вебтуны | Никогда не публиковать произведения с этими тегами | Нет | 18+ | Для взрослых |
| `ja` | 漫画 | ウェブトゥーン | 投稿しないジャンル・タグ | なし | 18禁 | アダルト |
| `ko` | 만화 | 웹툰 | 게시하지 않을 장르 및 태그 | 없음 | 성인 | 성인 |
| `zh-Hans` | 漫画 | 条漫 | 从不发布的类型和标签 | 无 | 18禁 | 成人 |
| `zh-Hant` | 漫畫 | 條漫 | 從不發布的類型和標籤 | 無 | 18禁 | 成人 |
| `tr` | Mangalar | Webtoon'lar | Bu etiketleri taşıyan başlıkları asla paylaşma | Hiçbiri | +18 | Yetişkin |
| `pl` | Mangi | Webtoony | Nigdy nie publikuj tytułów z tymi tagami | Brak | 18+ | Dla dorosłych |
| `ar` | مانغا | ويبتون | عدم نشر العناوين ذات هذه الوسوم أبدًا | لا شيء | 18+ | للبالغين |
| `he` | מנגה | וובטונים | לא לפרסם אף פעם כותרים עם התגיות | אין | 18+ | למבוגרים |
| `id` | Manga | Webtoon | Jangan pernah posting judul dengan tag ini | Tidak ada | 18+ | Dewasa |
| `ms` | Manga | Webtoon | Jangan sekali-kali siar tajuk dengan tag ini | Tiada | 18+ | Dewasa |
| `vi` | Manga | Webtoon | Không bao giờ đăng tác phẩm có các thẻ này | Không có | 18+ | Người lớn |
| `th` | มังงะ | เว็บตูน | ไม่โพสต์เรื่องที่มีแท็กเหล่านี้ | ไม่มี | 18+ | ผู้ใหญ่ |
| `hi` | मांगा | वेबटून | इन टैग वाले टाइटल कभी पोस्ट न करें | कोई नहीं | 18+ | वयस्क |
| `uk` | Манга | Вебтуни | Ніколи не публікувати твори з цими тегами | Немає | 18+ | Для дорослих |
| `nl` | Manga’s | Webtoons | Titels met deze tags nooit plaatsen | Geen | 18+ | Volwassenen |
| `sv` | Manga | Webtoons | Publicera aldrig titlar med taggarna | Inga | 18+ | Vuxen |
| `cs` | Manga | Webtoony | Nikdy nezveřejňovat tituly se štítky | Žádné | 18+ | Pro dospělé |
| `el` | Manga | Webtoon | Να μη δημοσιεύονται ποτέ τίτλοι με ετικέτες | Κανένα | 18+ | Για ενήλικες |
| `ro` | Manga | Webtoonuri | Nu publicați niciodată titluri cu aceste etichete | Niciunul | 18+ | Pentru adulți |
| `hu` | Mangák | Webtoonok | Soha ne tedd közzé az ilyen címkéjű címeket | Nincs | 18+ | Felnőtt |

`Notify me` enables new episode alerts. `Notify when Stub is closed` asks separately for alerts after the last Stub tab closes.
`Stop notifications` turns off both choices on this website. Keep the name Stub unchanged.

`Start watch parties and share invites in your live activity` is a separate, optional switch. An invitation goes wherever Social shows the live activity, including to friends if the viewer enabled that in Social. Keep the action label `Join watch together`.

`Share live activity` covers both destinations. `Friends on Social` shows whether friends see it in Social.
Use `On` and `Off` for its current state, `Turn on` and `Change` for the action that opens Social's settings.
Discord has its own connection status. `Watch on Stub` and `Read on Stub` stay within 32 characters for Discord Rich Presence
buttons. `Paused#live activity` uses the video playback word, separate from `Paused#list status`.

| | Share live activity | Friends on Social | Watch on Stub | Read on Stub | Paused (live activity) |
| --- | --- | --- | --- | --- | --- |
| `es-419` | Compartir actividad en vivo | Amigos en Social | Ver en Stub | Leer en Stub | En pausa |
| `pt-BR` | Compartilhar atividade ao vivo | Amigos no Social | Assistir no Stub | Ler no Stub | Pausado |
| `fr` | Partager l’activité en direct | Amis sur Social | Regarder sur Stub | Lire sur Stub | En pause |
| `de` | Live-Aktivität teilen | Freunde auf Social | Auf Stub ansehen | Auf Stub lesen | Pausiert |
| `it` | Condividi l’attività in tempo reale | Amici su Social | Guarda su Stub | Leggi su Stub | In pausa |
| `ru` | Делиться текущей активностью | Друзья в Social | Смотреть в Stub | Читать в Stub | На паузе |
| `ja` | 現在のアクティビティを共有 | Social のフレンド | Stub で視聴 | Stub で読む | 一時停止中 |
| `ko` | 실시간 활동 공유 | Social 친구 | Stub에서 시청 | Stub에서 읽기 | 일시 중지됨 |
| `zh-Hans` | 分享实时动态 | Social 好友 | 在 Stub 观看 | 在 Stub 阅读 | 已暂停 |
| `zh-Hant` | 分享即時動態 | Social 好友 | 在 Stub 觀看 | 在 Stub 閱讀 | 已暫停 |
| `tr` | Canlı etkinliği paylaş | Social'daki arkadaşlar | Stub'da izle | Stub'da oku | Duraklatıldı |
| `pl` | Udostępniaj bieżącą aktywność | Znajomi w Social | Oglądaj w Stub | Czytaj w Stub | Wstrzymano |
| `ar` | مشاركة النشاط المباشر | الأصدقاء على Social | المشاهدة على Stub | القراءة على Stub | إيقاف مؤقت |
| `he` | שיתוף פעילות בזמן אמת | חברים ב־Social | צפייה ב-Stub | קריאה ב-Stub | מושהה |
| `id` | Bagikan aktivitas langsung | Teman di Social | Tonton di Stub | Baca di Stub | Dijeda |
| `ms` | Kongsi aktiviti langsung | Rakan di Social | Tonton di Stub | Baca di Stub | Dijeda |
| `vi` | Chia sẻ hoạt động trực tiếp | Bạn bè trên Social | Xem trên Stub | Đọc trên Stub | Tạm dừng |
| `th` | แชร์กิจกรรมสด | เพื่อนใน Social | ดูบน Stub | อ่านบน Stub | หยุดชั่วคราว |
| `hi` | लाइव गतिविधि शेयर करें | Social पर दोस्त | Stub पर देखें | Stub पर पढ़ें | रुका हुआ |
| `uk` | Ділитися поточною активністю | Друзі в Social | Дивитись у Stub | Читати у Stub | На паузі |
| `nl` | Live-activiteit delen | Vrienden op Social | Bekijken op Stub | Lezen op Stub | Gepauzeerd |
| `sv` | Dela liveaktivitet | Vänner på Social | Titta på Stub | Läs på Stub | Pausad |
| `cs` | Sdílet aktuální aktivitu | Přátelé na Social | Sledovat na Stubu | Číst na Stubu | Pozastaveno |
| `el` | Κοινοποίηση ζωντανής δραστηριότητας | Φίλοι στο Social | Παρακολούθηση στο Stub | Ανάγνωση στο Stub | Σε παύση |
| `ro` | Distribuie activitatea în timp real | Prieteni pe Social | Urmăriți pe Stub | Citiți pe Stub | În pauză |
| `hu` | Élő tevékenység megosztása | Ismerősök a Socialon | Megtekintés a Stubon | Olvasás a Stubon | Szüneteltetve |

## Footer, paging and errors

A long list's controls are named after its heading (`{list} pages`), which arrives in the nominative, so German,
Russian and Polish write it after a colon (`Seiten: {list}`). Japanese, Korean and Chinese put the 404 after the words
(`ページが見つかりません（404）`), since a number beside their own text takes no space.

| | Legal | Privacy | page (of a list) | Reload |
| --- | --- | --- | --- | --- |
| `es-419` | Aviso legal | Privacidad | página | Recargar |
| `pt-BR` | Aviso legal | Privacidade | página | Recarregar |
| `fr` | Mentions légales | Confidentialité | page | Recharger |
| `de` | Rechtliches | Datenschutz | Seite | Neu laden |
| `it` | Note legali | Privacy | pagina | Ricarica |
| `ru` | Правовая информация | Конфиденциальность | страница | Перезагрузить |
| `ja` | 法的情報 | プライバシー | ページ | 再読み込み |
| `ko` | 법적 고지 | 개인정보 보호 | 페이지 | 새로고침 |
| `zh-Hans` | 法律声明 | 隐私 | 页 | 重新加载 |
| `zh-Hant` | 法律聲明 | 隱私權 | 頁 | 重新載入 |
| `tr` | Yasal bilgiler | Gizlilik | sayfa | Yeniden yükle |
| `pl` | Informacje prawne | Prywatność | strona | Odśwież |
| `ar` | قانوني | الخصوصية | صفحة | إعادة التحميل |
| `he` | משפטי | פרטיות | עמוד | טעינה מחדש |
| `id` | Informasi hukum | Privasi | halaman | Muat ulang |
| `ms` | Notis undang-undang | Privasi | halaman | Muat semula |
| `vi` | Pháp lý | Quyền riêng tư | trang | Tải lại |
| `th` | ข้อกฎหมาย | ความเป็นส่วนตัว | หน้า | โหลดซ้ำ |
| `hi` | कानूनी जानकारी | निजता | पेज | फिर से लोड करें |
| `uk` | Правова інформація | Конфіденційність | сторінка | Перезавантажити |
| `nl` | Juridisch | Privacy | pagina | Opnieuw laden |
| `sv` | Juridisk information | Integritet | sida | Läs in igen |
| `cs` | Právní informace | Soukromí | stránka | Načíst znovu |
| `el` | Νομικά | Απόρρητο | σελίδα | Επαναφόρτωση |
| `ro` | Informații juridice | Confidențialitate | pagină | Reîncărcați |
| `hu` | Jogi információk | Adatvédelem | oldal | Újratöltés |

## Stub's widget on a Social page

The widget (`src/widget-picks`) lets people choose titles for their Social page in the page editor. A selection
can mix shows, films and books. Translate `Pick media` and `No picks yet.` to cover the whole range.
The widget’s `Title or Stub link` placeholder covers both ways to add a work. Type its title to search, or paste a
link to its Stub page, including for a work that search does not list. Keep `Stub` in Latin script.

Use the same noun phrase for the selection in `Your picks` and `Edit picks` (`sélection`, `Auswahl`, `подборка`,
`精选`, `選んだ作品`). Keep `Full` short. It replaces `Add` when the list has no room for another title.
`Added` marks a title already selected. Where it takes a gender, match the word for a title or work.
The widget offers a language only when its catalogue includes every widget message.

| | Your picks | Edit picks | Pick media | No picks yet. | Title or Stub link | Full | Added |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `es-419` | Tu selección | Editar selección | Elegir títulos | Aún no se eligió ningún título. | Título o enlace de Stub | Lista llena | Agregado |
| `pt-BR` | Sua seleção | Editar seleção | Escolher títulos | Nenhum título escolhido ainda. | Título ou link do Stub | Lista cheia | Adicionado |
| `fr` | Votre sélection | Modifier la sélection | Choisir des titres | Aucun titre choisi pour l’instant. | Titre ou lien Stub | Liste pleine | Ajouté |
| `de` | Deine Auswahl | Auswahl bearbeiten | Titel auswählen | Noch nichts ausgewählt. | Titel oder Stub-Link | Voll | Hinzugefügt |
| `it` | La tua selezione | Modifica selezione | Scegli titoli | Nessun titolo scelto per ora. | Titolo o link di Stub | Lista piena | Aggiunto |
| `ru` | Ваша подборка | Изменить подборку | Выбрать произведения | В подборке пока ничего нет. | Название или ссылка на Stub | Нет места | Добавлено |
| `ja` | 選んだ作品 | 選んだ作品を編集 | 作品を選ぶ | まだ作品が選ばれていません。 | タイトルまたは Stub のリンク | 上限 | 追加済み |
| `ko` | 내 선택 | 선택 편집 | 작품 선택 | 아직 고른 작품이 없어요. | 제목 또는 Stub 링크 | 가득 참 | 추가됨 |
| `zh-Hans` | 你的精选 | 编辑精选 | 挑选作品 | 还没有挑选作品。 | 标题或 Stub 链接 | 已满 | 已添加 |
| `zh-Hant` | 你的精選 | 編輯精選 | 挑選作品 | 還沒有挑選作品。 | 標題或 Stub 連結 | 已滿 | 已新增 |
| `tr` | Seçimleriniz | Seçimi düzenle | İçerik seç | Henüz içerik seçilmedi. | Başlık veya Stub bağlantısı | Dolu | Eklendi |
| `pl` | Twój wybór | Edytuj wybór | Wybierz tytuły | Nie wybrano jeszcze żadnych tytułów. | Tytuł lub link do Stub | Brak miejsca | Dodano |
| `ar` | اختياراتك | تعديل الاختيارات | اختيار أعمال | لم يتم اختيار أي عمل بعد. | العنوان أو رابط Stub | ممتلئ | مضاف |
| `he` | הבחירות שלך | עריכת הבחירות | בחירת כותרים | עדיין לא נבחרו כותרים. | כותר או קישור ל-Stub | מלא | נוסף |
| `id` | Pilihan Anda | Ubah pilihan | Pilih judul | Belum ada judul yang dipilih. | Judul atau tautan Stub | Penuh | Ditambahkan |
| `ms` | Pilihan anda | Sunting pilihan | Pilih tajuk | Belum ada tajuk yang dipilih. | Tajuk atau pautan Stub | Penuh | Ditambah |
| `vi` | Lựa chọn của bạn | Sửa lựa chọn | Chọn tác phẩm | Chưa chọn tác phẩm nào. | Tiêu đề hoặc liên kết Stub | Đã đầy | Đã thêm |
| `th` | รายการที่คุณเลือก | แก้ไขรายการที่เลือก | เลือกเรื่อง | ยังไม่ได้เลือกเรื่องใด | ชื่อเรื่องหรือลิงก์ Stub | เต็มแล้ว | เพิ่มแล้ว |
| `hi` | आपका चुनाव | चुनाव बदलें | टाइटल चुनें | अभी तक कोई टाइटल नहीं चुना गया। | टाइटल या Stub लिंक | भर गया | जोड़ा गया |
| `uk` | Ваша добірка | Змінити добірку | Вибрати твори | У добірці поки нічого немає. | Назва або посилання на Stub | Немає місця | Додано |
| `nl` | Jouw selectie | Selectie bewerken | Titels kiezen | Nog geen titels gekozen. | Titel of Stub-link | Vol | Toegevoegd |
| `sv` | Ditt urval | Redigera urval | Välj titlar | Inga titlar valda än. | Titel eller Stub-länk | Fullt | Tillagd |
| `cs` | Váš výběr | Upravit výběr | Vybrat tituly | Zatím není nic vybráno. | Název nebo odkaz na Stub | Plno | Přidáno |
| `el` | Οι επιλογές σας | Επεξεργασία επιλογών | Επιλογή τίτλων | Δεν έχει επιλεγεί ακόμη κανένας τίτλος. | Τίτλος ή σύνδεσμος Stub | Πλήρες | Προστέθηκε |
| `ro` | Selecția dumneavoastră | Editați selecția | Alegeți titluri | Încă nu a fost ales niciun titlu. | Titlu sau link Stub | Listă plină | Adăugat |
| `hu` | A válogatásod | Válogatás szerkesztése | Címek kiválasztása | Még nincs kiválasztott cím. | Cím vagy Stub-link | Megtelt | Hozzáadva |
