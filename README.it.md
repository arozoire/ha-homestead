<p align="center"><img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/custom_components/homestead/brand/icon.png" width="128" alt="HA Homestead"></p>

# HA Homestead

[English](README.md) · **Italiano**

<p align="center"><a href="https://www.buymeacoffee.com/arozoire" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="40"></a></p>

Integrazione per Home Assistant per gestire orto, frutteto e giardino: piante, alberi da frutto, aiuole, un diario, spese, attrezzi, semi, raccolti e consigli basati sul meteo.

> [![Home Assistant Marketplace](https://img.shields.io/badge/Home_Assistant-Marketplace-41BDF5)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=arozoire&repository=ha-homestead&category=integration) [![Ultima release](https://img.shields.io/github/v/release/arozoire/ha-homestead?label=release)](https://github.com/arozoire/ha-homestead/releases/latest) [![Active installs](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fanalytics.home-assistant.io%2Fcustom_integrations.json&query=%24.homestead.total&label=active%20installs&color=41BDF5)](https://analytics.home-assistant.io/custom_integrations.json) · vedi *Cosa fa oggi*. Specifiche complete in [SPEC.md](SPEC.md).

Se HA Homestead ti è utile, una ⭐ su GitHub aiuta altri giardinieri a trovarla.

## Schermate

<p align="center"><img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/pc-zone.png" width="800" alt="La pagina di una zona: la pianta sopra la mappa, le piante per aiuola, il bilancio idrico, da fare"></p>

| Diario sul computer | Una pianta | Diario sul telefono |
|---|---|---|
| <img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/pc-diary.png" width="300" alt="Diario: meteo compatto, oggi nel giardino, allerte, da fare"> | <img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/pc-plant.png" width="300" alt="Un pero: il suo posto nella pianta, impollinatore, da fare, diario"> | <img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/phone-diary.png" width="150" alt="Diario sul telefono"> |

**🔨 Progetti** ([tre esempi](docs/projects.md); le foto al loro interno sono fatte al computer)

| Elenco | In corso | Finito |
|---|---|---|
| <img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/phone-projects.jpg" width="220" alt="Progetti: in corso con foto e budget, in pausa, idee con un costo indicativo"> | <img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/phone-project.jpg" width="220" alt="Un progetto in corso: budget, foto per inquadratura, spese con scontrini"> | <img src="https://raw.githubusercontent.com/arozoire/ha-homestead/main/docs/images/phone-project-done.jpg" width="220" alt="Un progetto finito: prima e dopo, costo, durata, dopo la fine"> |

<sub>Dati di prova: l'orto del re (Potager du Roi) a Versailles, come se fosse il nostro, disegnato sulla sua foto aerea (© IGN, BD ORTHO, Licence Ouverte 2.0). Interfaccia in inglese.</sub>

## Chiedi alla tua IA

ChatGPT, Claude, Gemini o Perplexity possono aiutarti a installare e configurare HA Homestead: indica loro **[docs/ai-assistant.md](docs/ai-assistant.md)** (in inglese: cosa fa, passi di configurazione e formato CSV se hai già una lista di piante o semi da importare).

## Principio guida

**Non sporcare Home Assistant**: nessuna area creata, poche entità aggregate, rimozione pulita (disinstallando, i dati vengono cancellati da HA; le foto restano nella cartella media con un ultimo backup).

## Cosa fa oggi

| Funzione | Come |
|---|---|
| Zone (aiuole, frutteto, serra) | Disegnate a clic nel pannello; servizi `add_zone`, `update_zone`, `delete_zone`; gerarchia interna, superficie calcolata dal poligono |
| Pannello "Giardino" | Voce nella barra laterale: mappa satellitare, piante e zone, backup |
| Piante e alberi | Servizi `homestead.add_planting`, `update_planting`, `delete_planting`; `add_planting` (singolo o gruppo, forma all'impianto, altezza, portainnesto, posizione, prezzo) |
| Specie | Campo "Specie" con ricerca su **GBIF** e **Wikidata** (nome comune o scientifico); la specie scelta viene importata e salvata in locale (nomi comuni it/fr/en, famiglia, genere). Servizio `homestead.import_taxon` |
| Date della pianta | Origine: *già presente* (età stimata), *piantata da me* (messa a dimora + età all'impianto), *seminata da me* (semina + trapianto); l'età si aggiorna da sola |
| Fase lunare | Registrata automaticamente alla semina e alla messa a dimora |
| Diario | Scheda *Diario* (filtri per tipo, zona, anno) e sezione *Diario* nelle schede pianta e zona: potatura, concimazione, irrigazione, trattamento, semina, raccolta (quantità), innesto, problema, nota; fase lunare automatica; foto; un evento sulla zona vale per tutte le sue piante; costo e ricavo facoltativi diventano movimenti collegati. Servizi `add_event`, `update_event`, `delete_event` |
| Annate | Nella scheda pianta, *📊 Annate*: una riga per anno (e per coltura della stessa specie) con semina, trapianto, potature con luna e meteo, trattamenti, raccolto, ⭐ voto, ✅ da rifare / ❌ da evitare |
| Bilancio | Evento *⭐ Bilancio annata* (voto 1–5, raccolto scarso/normale/abbondante, da rifare, da evitare); chiesto subito dopo *🏁 Fine coltura* e, da settembre, nella scheda pianta |
| Meteo | Ogni evento registra il meteo della settimana prima (+3 giorni dopo per trattamenti e semine): temperatura media/min/max, umidità, pioggia, umidità, temperatura ed EC del suolo (per esempio un Ecowitt WH52). Dai tuoi sensori — quelli del suolo anche per zona (form della zona, *Sensori del suolo di questa zona*; vuoto = la zona sopra, poi quelli generali) — (statistiche a lungo termine di HA, scelti in *Configura*), il resto da Open-Meteo (gratis, senza account) |
| Attività pianificate | *📋 Da fare* nella scheda Diario e nella scheda pianta: tipo, pianta o zona, data, *ogni anno*; ✔ apre l'evento del diario già compilato. Servizi `add_task`, `update_task`, `delete_task`, `complete_task` |
| 🗓️ Lavori del weekend | Nel Calendario, *Cosa devo fare…*: scegli un lavoro (✂️ potatura, 🌿 concimazione, 🍎 raccolta, 🌱 semina) e un periodo (weekend, settimana, mese): le piante che secondo la scheda colturale hanno quel lavoro adesso e non sono ancora state fatte in questa stagione (per la semina, i lotti di semi), con il meteo di ogni giorno; sulla linea dell'anno le altre piante si sbiadiscono. **Crea attività con lista**: un'attività sola con tutte, una notifica; nel Da fare si spuntano una alla volta (ogni spunta scrive il diario di quella pianta; la raccolta chiede la quantità, un lotto di semi apre la semina), *Fatte tutte*, *＋ Aggiungi*, *↪ Ripianifica* (domani, weekend dopo o una data: quelle non ancora fatte passano a una nuova attività). Servizi `add_task` con `planting_ids` / `seed_ids`, `complete_task` con `items`, `postpone_task` |
| 🚨 Avvisi sulla mappa | Le piante e le zone che hanno bisogno di qualcosa adesso hanno il bordo colorato e una piccola icona. **Lampeggiano**: gelo o freddo oggi o domani sotto quello che la pianta sopporta (❄️ rosso), caldo oltre il limite di una coltura (🔥 arancio), riparo riscaldato troppo freddo (❄️ rosso). **Fermi**: lavori in ritardo (⏰ arancio, si spegne dopo 30 giorni), zone da annaffiare (💧 blu). Nella lista vengono per prime, con il motivo scritto, e un tocco apre la pianta o la zona. Lavoro in ritardo che hai deciso di non fare: **⏭ Salta quest'anno** (o questa volta), per tutta l'attività o per una sola pianta della lista: niente nel diario, e torna la volta dopo. Azione `skip_task` |
| 📸 Foto negli anni | *Altro → Foto delle zone*: scegli zone e piante singole (una pianta che muore esce dal piano da sola) e i **periodi** (inizio / metà / fine di un mese, 14 giorni ciascuno) oppure *ogni N settimane*. Ogni periodo apre un'attività con lista (una notifica, e di nuovo 3 giorni prima della fine); **📸 Scatta** apre la fotocamera dal vivo con la foto precedente in trasparenza (regolabile) per rifare la stessa inquadratura, oppure la fotocamera del telefono a risoluzione piena. Gli originali restano **senza compressione** nella cartella media di HA scelta nelle opzioni (va bene un NAS aggiunto in *Impostazioni → Sistema → Archiviazione*), con una copia piccola per le liste. Nelle schede zona e pianta, *📸 Negli anni*: griglia anni × periodi, **↔ Confronta** due foto con il cursore, **▶ Timelapse**, scarica l'originale. Servizio `set_photo_plan` |
| 📐 Zona in pianta | *📐 In pianta* nella scheda zona (o toccando una zona): la zona come disegno tecnico in metri, griglia fino a 10 cm. **📏 Lati**: scrivi le misure vere; **↺ ↻ ▭ Allinea**: ruota il disegno (di 15°, o con il lato più lungo orizzontale; freccia del nord, ricordato per zona); **▦ Aiuola**: un rettangolo misurato dall'angolo della zona, oppure **disegnata** angolo per angolo (agganciata alla griglia e agli angoli esistenti); **🌱 Pianta**: una pianta, **una fila** (un gruppo lungo una linea) o **riempi un'aiuola** (quante ne stanno, a quinconce). Trascina le piante per spostarle, si agganciano alla griglia; ogni pianta ha l'**icona della sua coltura** (🍅 🥕 🧅 🫘 🍓 …) con un **anello colorato per gruppo** — stessa coltura, varietà e data di impianto, quindi un pomodoro piantato due settimane dopo ha un altro colore — e **🏷️ Legenda** elenca i gruppi (toccandone uno si evidenzia); **✂️ Posizionale una per una**: le piante di un gruppo (×8) hanno ognuna il suo posto da trascinare, ma il gruppo resta una sola pianta per raccolte, trattamenti e annaffiature; **🔗 Riunisci nel gruppo** le piante della stessa coltura e data che erano state divise; il cerchio d'ingombro viene dalla scheda colturale. **🤝 Vicini sbagliati** entro 1 m (consociazioni CropGraph) e **🐝 impollinatori** dei fruttiferi autosterili (solo se la varietà è nota; maschi del kiwi) |
| 💧 Acqua | *Come si bagna* su zone e piante (solo pioggia, annaffiatoio, tubo, goccia, dall'alto). **🚰 Valvola** sulla zona (una valvola o un interruttore, con qualsiasi modo): ogni apertura diventa un'annaffiatura con la durata, e con l'acqua usata se c'è un contatore; zone sulla stessa valvola con un tubo spostato a mano: *Il tubo è qui adesso* (grazie a FedgarLurch). **Bilancio idrico** per zona, senza inserire niente: pioggia meno evaporazione (ET₀ di Open-Meteo) dall'ultima annaffiatura, vincono i sensori di umidità del suolo della zona (più sensori vengono mediati); anche un vaso o un albero giovane può avere i suoi; barre degli ultimi 14 giorni nella scheda zona, un tocco registra l'annaffiatura. **Litri da dare** dalla superficie della zona (o delle sue aiuole piantate) e minuti dalla portata della valvola, imparata dalle annaffiature con il contatore; una *acqua necessaria %* per zona, che un sensore di umidità nella zona può suggerire. Homestead non apre valvole: l'azione `water_advice` dà i numeri alla tua automazione o centralina ([guida ed esempi, in inglese](docs/irrigation.md)). **🌳 Alberi giovani**: alberi, arbusti e rampicanti seguiti per 2 anni dalla messa a dimora (o dal trapianto), non dall'età. Promemoria del mattino *da annaffiare oggi* |
| ✨ Oggi nel giardino | Nel Diario, tutto calcolato: acqua per zona, alberi giovani, **ore di freddo** dal 1° novembre (con il fabbisogno di ogni specie nella sua scheda), **gradi-giorno** da gennaio confrontati con l'anno scorso, **luce** (cipolle a giorno lungo), **si può piantare fuori?** per lotti di semi e piantine (suolo dal sensore o dalla previsione Open-Meteo, notti, un giorno migliore), parassiti che di solito arrivano ora, trattamenti da giudicare |
| 🌦️ Fiducia nelle previsioni | Ogni previsione viene tenuta dove cambia e confrontata coi tuoi sensori: sotto ogni giorno della striscia meteo un voto 1–5 (toccalo: come è cambiata la previsione di quel giorno, versione dopo versione, e cosa è stato misurato), *Oggi coi tuoi sensori* (più freddo, più pioggia, pressione in calo forte: sembra giusta o sbagliata), in Analisi l'errore per giorni di distanza, quante volte cambia, lo scarto del tuo giardino (notti più fredde del previsto spostano le allerte gelo) e quante volte un calo forte della pressione ha portato pioggia |
| 🐛 Parassiti | Evento *Problema* con cosa e quanto; *Trattamento* con *ha funzionato?* (chiesto 10 giorni dopo). Nella scheda pianta i problemi di quella coltura negli anni; dopo due anni i gradi-giorno a cui arrivano |
| 🌰 Semi tuoi, 🔁 scalari, 🔄 anno prossimo | *🌰 Raccogli i semi* da una pianta → lotto collegato alla pianta madre, e la **linea** della varietà (germinazione e resa per pianta, generazione per generazione). *🔁 Semina scalare* da un lotto: un'attività che torna ogni N settimane fino a una data. *🔄 L'orto l'anno prossimo*: su una zona orto (settembre–marzo) la famiglia proposta per ogni aiuola dopo gli ultimi 3 anni |
| 📄 L'annata in una pagina | *Altro → Resoconto dell'annata*: raccolto, uova, saldo, piante nuove, raccolti migliori, meteo, parassiti, cose da rifare ed evitare; *🖨️ Stampa* |
| Promemoria sul telefono | Ora e telefoni in *Configura*; tocco → form del diario precompilato; ✔ Fatto dalla notifica |
| 📬 Riepilogo della domenica | Una volta alla settimana, all'ora dei promemoria, al massimo cinque righe e solo quando c'è qualcosa da dire: allerte dei prossimi giorni, attività della settimana e quelle in ritardo, **il meteo passato** (pioggia, giorno più caldo, notte più fredda, quante volte la previsione di pioggia era giusta), il piano, il raccolto della settimana per coltura, zone da annaffiare, uova rispetto alla settimana prima, miele e legna se quei moduli sono accesi. Tocco → *La settimana*. Proposto una volta nel Diario, poi *Altro → Moduli*; *Mandane uno ora* per provarlo. Servizio `send_summary` |
| 📅 La settimana | *Altro → La settimana*, o un tocco sulla notifica della domenica: tutta la settimana in una pagina. Allerte meteo; da fare con i suoi pulsanti (*✔ Fatto*, *↪* al giorno migliore secondo le previsioni, *💧 Annaffiato*, il piano del mese); il tempo che ha fatto giorno per giorno (minima–massima, pioggia, previsione di pioggia giusta o sbagliata); raccolto per coltura rispetto alla settimana prima; uova in 8 settimane; lavori fatti, foto e spese. Ogni riga apre la sua pianta, zona, attività o voce del diario; ‹ › per le settimane passate. Niente da compilare, i blocchi senza dati non compaiono |
| 🌩️ Danni da temporale | Dopo la grandine o il vento forte, una sola domanda: *ci sono danni?* Con [Hail Watch](https://github.com/arozoire/ha-hail-watch) installato (radar meteo italiano), una sola notifica mezz'ora dopo la grandine su casa, al mattino se è successo di notte; lo stesso per le raffiche da 70 km/h (regolabile) con un sensore di raffica scelto nelle opzioni. Un tocco apre la pagina dei danni: zone e piante *niente / lieve / grave*, una foto dove serve; *Nessun danno* chiude tutto, anche dalla notifica (che si può spegnere: la domanda resta nel Diario). I danni vanno nel diario di ogni zona e pianta, e in Analisi la grandine sta accanto al raccolto dell'anno. Senza Hail Watch, solo una domanda nel Diario quando Open-Meteo segnala grandine. *Altro → Temporali e danni*: temporali passati, *🧊 Ha grandinato*, e casa, auto o pannelli solari da controllare (spenti di base). Servizi `answer_storm`, `delete_storm`, `set_storm_settings` |
| To-do e calendario HA | `todo.ha_homestead_garden_tasks` (spuntare = registrare nel diario oggi; si possono aggiungere voci dall'app HA) e `calendar.ha_homestead_garden` (attività pianificate sul loro giorno o periodo, i mesi di semina e messa a dimora del piano, ✔ eventi fatti) |
| Inizio pianta | Il diario mostra in fondo semina, messa a dimora/trapianto o "presente da ~N anni" (dai dati della pianta) |
| Comodità | 🗺️ nell'intestazione nasconde/mostra la mappa; *+ Raccolta* (ripete l'ultima quantità), *🔁 Ripeti l'anno prossimo* (nuova coltura con stessa specie, varietà e zona) |
| Spese | Scheda *Spese* (spese, ricavi, saldo) nel pannello (totale dell'anno per categoria, modifica, eliminazione) o servizi `add_expense`/`update_expense`/`delete_expense`; il prezzo di piante e attrezzi diventa una spesa; nella scheda pianta: totale speso + *+ Spesa* |
| Attrezzi | Scheda *Attrezzi* (stato a colori, 🔧 manutenzione scaduta, 💶 costo totale: acquisto + spese collegate, e costo all'anno) o servizi `add_tool`/`update_tool`/`delete_tool` |
| Foto | Nella scheda pianta: *📷 Aggiungi foto* (fotocamera o galleria del telefono), ridotte a 1600 px e salvate in `/media/homestead/`; visibili solo agli utenti HA |
| Sfondo "Nessuna mappa" | Dal selettore dei livelli: zoom fino al livello 23 per lavorare dentro un'aiuola |
| 🗺️ Mappa più nitida | *Altro → Sfondi della mappa*: un'ortofoto del tuo Paese (un GeoTIFF grande si ritaglia attorno al giardino nel browser, si inviano pochi MB), un servizio WMS/XYZ, o una foto da drone posizionata con due punti ([guida](docs/aerial-photos.md), in inglese) |
| Menu | 📓 Diario (si apre per primo), 📅 Calendario, 🗺️ Mappa (Piante / Zone), 📈 Analisi, ⋯ Altro (Semi, Spese, Attrezzi, Impostazioni, Backup, Azzera tutto); in basso sul telefono, in alto sul computer; la mappa solo nella scheda Mappa e nelle schede pianta/zona |
| 📓 Diario veloce | Meteo dei 14 giorni con allerte e attività, Da fare della settimana, pulsanti 🍅 Raccolta, 🥚 Uova, 💧 Irrigazione, 📝 Nota; piante *In raccolta adesso* e *Aggiornate di recente* con **+ Raccolta** in un tocco (quantità dell'ultima volta, − / +, ✔), ricerca; sotto il diario completo con filtri |
| 🔁 Ripeti l'orto | Scheda Mappa: le colture annuali dell'anno scorso da spuntare (voto e "da evitare" accanto) diventano nuove piante con stessa zona e varietà |
| 🔧 Manutenzione attrezzi | *Manutenzione ogni (mesi)* + prossima data; ✔ Manutenzione fatta sposta la prossima (costo facoltativo → spesa collegata all'attrezzo); nel Calendario (gruppo Attrezzi e schede delle 2 settimane) e promemoria sul telefono il giorno stesso |
| Tipo di pianta automatico | Dalla specie: albero, albero da frutto, arbusto, rampicante per genere (melo, nocciolo, vite, quercia…), ortaggio/aromatica/fiore dalla categoria CropGraph; proposto alla scelta della specie e con 🏷️ *Completa i tipi mancanti* per le piante già inserite |
| Piante morte o tolte | Nascoste da mappa e lista della scheda Mappa; *Mostra le piante morte o tolte* per rivederle (restano nel diario e nelle analisi) |
| 🌱 Semenzaio | Zona di tipo *Semenzaio*; dalla scheda Semi *🌱 Semina* (quanti semi, dove, cosa aspettarsi dagli anni scorsi e dall'età del lotto); nel Diario *🌱 In semenzaio*: giorni dalla semina, *in ritardo* rispetto agli anni passati, *pronte da trapiantare*; *🌿 Nate* (data e quante → giorni e % di nascita); *↪️ Trapianta* tutte o una parte (la parte diventa una pianta nuova), avviso se arriva una notte fredda; Analisi *Germinazione negli anni* |
| Tocco su una zona | Sulla mappa: *+ Pianta qui* nel punto toccato, *🌱 Semina qui* sul semenzaio, *Trapianta dal semenzaio*, *+ Evento*, *Scheda zona* |
| 🏁 Fine della pianta | Motivo: ✅ finita (poi bilancio della stagione), 💀 morta (causa: gelo, siccità, malattia, parassiti, animali), 🗑️ tolta; Analisi *💀 Perdite negli anni* |
| 🪴 Piante da interno | Zona *In casa* per stanza; per pianta *annaffia ogni N giorni* (più lento d'inverno) o un sensore di umidità del terriccio, *concima ogni N settimane* (marzo–settembre), rinvaso proposto in primavera (campi visibili solo per le piante in una zona da interno); nel Diario il giro *da annaffiare* per stanza con un solo **💧 Annaffiate**, *🏖️ via fino al* per sapere cosa annaffiare prima di partire; promemoria del mattino |
| 🩺 Note di cura | Per ogni pianta, sotto la scheda colturale, un riquadro *Cura* chiuso dove scrivere le proprie note (quando potare, cosa le piace, cosa è andato storto) |
| 🔥 Legna | *Legna bruciata* a fine inverno (q, steri o m³): catasta, legna stagionata (18 mesi), consumo per inverno con i giorni di gelo, quanta ne serve per l'inverno prossimo e quanta tagliare |
| 🌍 Lingue | Italiano, inglese, francese, tedesco, spagnolo, olandese (pannello, servizi, impostazioni, notifiche) |
| 🗑️ Azzera tutto | In *Altro*, solo amministratori, scrivendo RESET: cancella dati e foto, restano impostazioni e storico meteo |
| 📅 Calendario | *Da fare nelle prossime 2 settimane* (schede grandi con verdetto meteo, in ritardo in rosso, ✔), allerte, meteo; poi i mesi come linea continua con **il mese corrente al centro**: 12 mesi (6 prima, 5 dopo), 6 o 3 (ricordati su ogni dispositivo); la riga *oggi* in ogni riga, piante raggruppate per zona (gruppi che si aprono e chiudono), attività previste come pastiglie alla data e **periodi come barre**, quelle in ritardo in rosso sulla riga *oggi*, lavori del bosco. Ogni pianta mostra solo i **dati colturali che contano ancora** (niente mesi di semina per un albero già piantato); piante pianificate in corsivo con barre tratteggiate, anche quelle dell'anno dopo. Interruttori ricordati su ogni dispositivo: 🌿 scheda colturale, 📋 attività, 🗓️ piano, solo pianificate, e sotto *Filtri* un chip per tipo di attività; un tocco su una voce della **legenda** nasconde quel tipo di banda (concimazione, potatura…); *📜 Storico*: per anno, gli eventi fatti alla data sotto il meteo estremo (gelo, ondate di calore, grandine, piogge forti) |
| 🗓️ Il piano | Una pianta può essere **pianificata** per un mese a venire (anche l'anno dopo): *In terra a* mese + anno, e come parte: piantina comprata, semenzaio (il mese di semina viene dalle settimane al chiuso della coltura) o seme diretto. Non ancora in terra: niente allerte gelo o caldo, niente annaffiatura, fuori da analisi e liste rapide. Sulla mappa solo con l'interruttore **🗓️ Piano**, tratteggiate. Nel suo mese il Diario mostra *Dal piano, questo mese* con **🌱 Seminata oggi** (semenzaio: quale, semi e lotto; il posto nel giardino resta ricordato e **↪️ Trapianta** la rimette lì con un tocco), **✔ Piantata oggi**, ↪ mese dopo, ✕; la pagina della zona mostra il suo piano mese per mese; un promemoria sul telefono il primo del mese; il calendario di HA mostra i mesi. Servizio `start_planned` (tutto un gruppo o solo alcune piante) |
| 📋 Tutte le attività | *Altro → Tutte le attività*: ogni attività prevista di ogni anno (prima quelle in ritardo, poi mese per mese, piano compreso), ricerca, zona, tipo, aperte / fatte / tutte; ✔ su ogni riga; selezione multipla per spostare, segnare fatte o eliminare. Un'attività può essere **un giorno, un periodo** (*dal… al…*, in ritardo solo dopo l'ultimo giorno; le annuali tornano con lo stesso periodo) **o tutto il mese**, e può riguardare **più piante e zone** (una voce nel calendario, spuntate una per una) con un **prodotto** dal catalogo e la sua dose, copiati in ogni voce del diario. **✔ Fatta** anche nel form dell'attività |
| 📈 Analisi | Scheda a tutta larghezza: riquadro per anno (indice dell'annata, kg, saldo, meteo estremo); raccolti per coltura e zona negli ultimi 5 anni, **Totale o Per pianta** (10 pomodori un anno, 15 l'altro), colore = resa per pianta rispetto agli anni precedenti + voto della stagione, costo per kg; raccolto e meteo della coltura scelta; mese di potatura o messa a dimora a confronto; fase lunare alla semina vs voto (con avviso se i dati sono pochi); lezioni (da rifare / da evitare); uova per anno |
| ♻️ Compost | Zona di tipo *Compostiera*: solo eventi *rivoltare* e *raccolta* (qualità ★1–5 e note, niente kg); dopo 4 settimane senza rivoltare: suggerimento nel Diario e nel Calendario, notifica sul telefono (poi una volta a settimana) |
| 🐔 Animali da cortile | Zona di tipo *Animali da cortile* (il vecchio *Pollaio*, niente da cambiare): galline, quaglie, anatre, oche, tacchini, conigli, ognuno contato a parte da *+ Arrivo* (comprati, nati qui, spostati), *− Uscita* (volpe, malattia, vecchiaia, venduti…) e nascite (una cucciolata di conigli); **+ Uova** rapido per l'animale scelto; uova ultimi 7 giorni, mese, anno, a testa, costo per uovo; le registrazioni vecchie contano come galline; le uova non riempiono Diario e calendario HA |
| 🐾 Schede animale | Facoltative, per gli animali che segui uno per uno (un pollaio grande ne fa a meno): *🐾 I nostri animali* nel cortile, una scheda con nome, animale, razza, giorno di arrivo e note. *Comprato* o *nato qui* registra anche l'arrivo (uno in più nel conteggio), *già qui* dà solo il nome a un animale già contato; *↩ Uscita* registra l'uscita (uno in meno) e la scheda resta, sbiadita, con le sue foto. Nella scheda: **📸 Foto ora**, foto negli anni con le inquadrature e l'ultima in trasparenza, cure. Niente uova per animale. Servizi `add_animal_card`, `update_animal_card`, `leave_animal_card`, `delete_animal_card` |
| 🔨 Progetti | Qualcosa da costruire o rifare in giardino (una capanna, l'irrigazione, una siepe): un archivio facile, non un gestionale. *Un giorno vorrei…* con un costo indicativo → in corso → in pausa → finito o abbandonato, e si può sempre riprendere. **Una sola cifra di budget** con la barra di quanto hai speso, spese con la foto dello scontrino, foto dalla stessa inquadratura con l'ultima in trasparenza, didascalie, note. Alla fine: costo, durata, prima e dopo, timelapse; negli anni, *Dopo la fine* tiene foto e cura fuori dal costo. Si vede nella pagina delle sue zone. Spento finché non lo accendi: *Altro → 🧩 Moduli e scorciatoie*. **[Tre esempi con immagini](docs/projects.md)** (in inglese) |
| 🐝 Api | Zona *Apiario* con le *Arnie* come sottozone (senza disegno): ispezioni (forza 1–5, regina vista), **conte della varroa** (caduta naturale al giorno, o test zucchero/alcol in %) contro una soglia che scegli tu, uguale tutto l'anno o per mese, **trattamenti** con l'effetto dalle conte prima e dopo, nutrizione, sciamature, **miele in kg per arnia** (e per anno in Analisi); **calabrone asiatico**: avvistamenti e trappole, avviso nei mesi in cui è stato visto gli anni scorsi |
| 🌼 Fiori per le api | Zona *Fiori per le api* con le sue specie e i mesi di nettare e polline (da una tabella, tocca un mese per cambiarlo); contano anche le piante di tutto il giardino; i mesi senza nettare vengono segnalati, con cosa seminare |
| 💧 Circuito d'acqua | Zona *Circuito idroponico* con aiuole e *Vasche* come sottozone: pH, EC e temperatura dell'acqua dai sensori, test a mano (ammoniaca, nitriti, nitrati), pesci per vasca con arrivi, perdite, raccolte, mangime e pesate, **↔ sposta pesci** da una vasca all'altra |
| Allerte gelo e caldo | Gelo sotto la rusticità di ogni pianta (piante giovani o tenere da 0 °C), ondata di calore (3 giorni con massima ≥ 35 °C **e** minima ≥ 22 °C), caldo estremo (≥ 40 °C), troppo caldo per le colture fresche; riquadro nel Diario, sensore `sensor.ha_homestead_weather_alerts`, notifica sul telefono a scelta: mai, solo con un'attività prevista quei giorni, sempre |
| Regole meteo | Per ogni attività prevista: trattamento (pioggia entro 48 h, vento, caldo), potatura (gelo nei giorni dopo, pioggia), semina (notti fredde per le colture calde), irrigazione (pioggia in arrivo)… con il giorno buono più vicino; anche nel promemoria sul telefono |
| Date di gelo e storico | Calcolate dai tuoi sensori (statistiche di HA), Open-Meteo per gli anni mancanti; usate per adattare il calendario colturale |
| Calendario colturale esteso | ~1.350 specie da CropGraph con le date adattate alle tue gelate, famiglia e consociazioni (🤝 sta bene con / 🚫 tenere lontano da, ✓ quelle già nel giardino) |
| Import CSV | Schede *Piante* e *Semi*: *📄 Modello CSV* scarica il file con le colonne (separatore `;`, apribile con Excel); *📥 Importa CSV* mostra ogni riga prima di importare: valori non capiti (zona, tipo, data gg/mm/aaaa, numeri) si correggono lì, le righe già presenti restano senza spunta |
| Immagine della specie | Nei suggerimenti della ricerca specie e accanto alla specie collegata: foto da Wikimedia Commons (proprietà P18 di Wikidata); un tocco la apre in grande; le specie importate prima la recuperano quando le scegli di nuovo |
| Prezzo alla creazione | Nuova pianta: *Prezzo* e *Fornitore* diventano subito una spesa |
| Tipo di pianta | Albero, albero da frutto, arbusto, rampicante, ortaggio, aromatica, fiore: icona sulla mappa e nella lista (proposto dal tipo di zona) |
| Negli anni scorsi | Riquadro *📅 Negli anni scorsi, in questo periodo* (scheda pianta, zona e Diario); nel form evento *↩️ L'ultima volta* con data, quantità, luna, meteo e voto dell'annata |
| Lavori di zona | Lavorazione terreno, diserbo, pacciamatura, sfalcio: un evento sulla zona (es. tutto l'orto) |
| Bilancio | Scheda *Spese*: anno a scelta (o tutti), spese, ricavi, saldo, mese per mese, per pianta |
| Bosco e legna | Zona di tipo *Bosco* con le essenze principali; eventi pulizia, taglio legna (essenza, quantità in quintali, steri o m³ a scelta), raccolta rami, raccolta spontanea (funghi, castagne…); legna per anno nella scheda zona |
| Semi | Scheda *Semi*: specie, varietà, anno, fornitore, quantità; avviso quando invecchiano (durata tipica per famiglia, modificabile); il lotto si sceglie nella pianta seminata. Filtri (cerca, anno, genere, fornitore, da usare/finiti) e *☑ Seleziona* per più lotti insieme: *🌱 Semina* (una semina per lotto, stessa zona e data), *📋 Programma* (un'attività di semina con la lista), *✔ Finiti*, *🗑️ Elimina*. Servizi `add_seed_lot`, `update_seed_lot`, `delete_seed_lot` |
| Rotazione | Consiglio nel form pianta se nella stessa zona c'era la stessa famiglia negli ultimi 3 anni; colture per anno nella scheda zona |
| Lista della spesa | 🛒 da semi e da prodotti di concimazione/trattamento → lista della spesa di HA (`todo.shopping_list`) |
| Dati colturali | Scheda pianta *🌿 Scheda colturale*: esposizione, rusticità, distanza, mesi di semina, impianto, fioritura e raccolta (tabella di base di ~85 specie, valori indicativi per clima temperato; *✏️ Correggi* salva i tuoi valori). Nel Diario *📆 Questo mese*: semi da seminare, piantine da mettere a dimora, raccolte. Servizi `set_crop_profile`, `delete_crop_profile` |
| Esportazione | Servizio `homestead.export` (risposta con tutti i dati) |

### Pannello "Giardino"

| Azione | Come |
|---|---|
| Nuova pianta | *+ Nuova pianta* → clic sulla mappa → compila nome e specie |
| Posizionare una pianta esistente | Clic sulla pianta "non sulla mappa" nella lista → clic sulla mappa |
| Spostare | Seleziona la pianta → trascina il segnaposto |
| Stato | Verde = attiva, rosso = morta, grigio = rimossa |
| Nuova zona | Scheda *Zone* → *+ Nuova zona* → clic sugli angoli → *Fine* → nome e tipo |
| Zona di una pianta | Proposta in automatico se la pianta cade dentro un poligono (la zona più piccola) |
| Lotti e specie di pesci | Nel circuito o nella vasca: lotti di pesci con specie e lotti genitori, che restano gli stessi quando una parte cambia vasca; schede delle specie compilate da te (intervalli dell'acqua, alimentazione); valori ideali per vasca, altrimenti quelli accettati da tutte le sue specie, con avviso se le specie della stessa vasca non vanno d'accordo |
| Scorte | *Altro → 🧺 Scorte* o la scheda della zona: segni un sacco o una confezione come comprato, aperto, finito. Calcola il consumo al giorno e per animale (cortile misto: indica chi lo mangia), segnala i periodi anomali, prevede quando finisce il sacco aperto, avvisa delle scadenze e dà il costo vero per uovo. Quando un sacco è finito o finisce entro 10 giorni va nella lista della spesa di Home Assistant, una volta sola. **Prodotti**: NPK, bio, dose, rame e tempo di carenza; li scegli nel diario, avviso ⏳ se raccogli troppo presto e 🟢 rame per ettaro all'anno rispetto al limite bio |
| Scorciatoie | 📌 *Fissa in alto* nella scheda di una zona (o *Altro → 🧩 Moduli e scorciatoie*): una fila sotto le schede apre la pagina della zona (pulsanti rapidi, oggi, da fare, piante per aiuola, diario). Per dispositivo |
| Moduli | *Altro → 🧩 Moduli e scorciatoie*: spegni quello che non usi (animali da cortile, api, acqua e pesci, bosco, piante da interno, compost) e accendi quello che è in più (🔨 progetti); sparisce dai menu di zone ed eventi, i dati restano. Per tutta la casa (servizio `set_modules`) |
| Opzioni del giro foto | Stessa pagina, per dispositivo: copia di ogni foto sul telefono (cartella Download su Android), invio solo in Wi-Fi (coi dati mobili le foto aspettano ⏳; su iPhone il browser non dice la rete e si inviano sempre) |
| Backup | In *Altro*: *💾 Esporta JSON* scarica tutti i dati e i collegamenti alle foto (non i file delle foto); *🗜️ Esporta con le foto (.zip)* aggiunge tutti i file delle foto, originali compresi (può essere grande); *📂 Ripristina* (solo admin) accetta i due file e sostituisce tutti i dati, dopo conferma. Da uno .zip tornano anche le foto, nella cartella media locale se quella d'origine (un NAS) non c'è |

Specie: solo piante (regno Plantae); le specie già importate si trovano anche senza internet; le ricerche online restano in memoria 24 h. Home Assistant deve poter raggiungere `api.gbif.org` e `www.wikidata.org` (dati aperti, nessun account).

I dati sono anche nei backup di Home Assistant (`.storage/homestead.data`), le foto anche se il backup include la cartella media (non un NAS). Rimuovere l'integrazione cancella i suoi dati da HA ma **lascia le foto** nella cartella media, con accanto un ultimo backup (`homestead/homestead-last-backup.json`): riaggiungendo l'integrazione il Diario mostra *♻️ Giardino ritrovato* per ripristinare tutto con un tocco. Per toglierle del tutto, cancella la cartella `homestead` da *Media*. Il Marketplace (o HACS) non fa backup.

Mappe: satellite **Esri World Imagery** (gratuito, senza account né pubblicità) e **OpenStreetMap**. Leaflet è incluso nell'integrazione, nessuna libreria scaricata da CDN; solo le tessere della mappa arrivano da internet.

### Impostazioni

*Impostazioni → Dispositivi e servizi → HA Homestead → **Configura*** (oppure ⚙️ in alto nel pannello):

| Impostazione | Default |
|---|---|
| Sensori meteo (temperatura, umidità, pioggia, umidità, temperatura ed EC del suolo, pressione atmosferica), **uno o più per tipo** (mediati; per la temperatura anche la minima e la massima di tutti) | nessuno: si usa Open-Meteo |
| **Invia i promemoria a** (uno o più `notify.mobile_app_…`) | nessuno: niente notifiche |
| **Ora dei promemoria** | 08:00 |
| **Previsioni meteo** (entità meteo di HA, es. Met.no) | nessuna: si usa Open-Meteo |
| **Allerte gelo e caldo sui telefoni** | solo con un'attività prevista in quei giorni |
| Ondata di calore: massima / minima notturna / giorni di fila | 35 °C / 22 °C / 3 |
| Caldo estremo: massima (anche un giorno) | 40 °C |
| **Unità**: come Home Assistant, metriche o imperiali (°F, pollici, piedi, acri, lb/oz, galloni; i dati restano salvati in metrico, le soglie di caldo qui sopra appaiono in °F) | come Home Assistant |

Ogni giorno, all'ora scelta, arriva una notifica per ogni attività prevista oggi (più un riepilogo delle attività in ritardo). **Toccandola** si apre il pannello sul form del diario già compilato; il pulsante **✔ Fatto** la registra subito nel diario.

Entità create: `sensor.ha_homestead_plantings`, `sensor.ha_homestead_expenses_this_year`, `sensor.ha_homestead_tools_needing_service`, `sensor.ha_homestead_weather_alerts`, `todo.ha_homestead_garden_tasks`, `calendar.ha_homestead_garden` (tutte sotto un solo dispositivo "HA Homestead").

## Fonti dei dati

| Dati | Fonte | Licenza |
|---|---|---|
| Specie (nomi, famiglia, immagini) | [Wikidata](https://www.wikidata.org), [GBIF](https://www.gbif.org), [Wikimedia Commons](https://commons.wikimedia.org) | CC0 / CC-BY / licenze dei file Commons |
| Calendario colturale, consociazioni, famiglie | [CropGraph](https://github.com/Cropgraph/cropgraph) (USDA Cooperative Extension e altri), estratto in `scripts/data/cropgraph.json` con `scripts/build_cropgraph.mjs`, poi trasformato in `data/crops.json` da `scripts/build_crops.py` | codice MIT, dati **CC-BY-4.0** |
| Tabella colturale di base (~85 specie) | valori indicativi per clima temperato, scritti per questo progetto | MIT |
| Meteo | i tuoi sensori, l'entità meteo di HA, [Open-Meteo](https://open-meteo.com) | CC-BY-4.0 (Open-Meteo) |

## Installazione

<!-- ha-marketplace:exclude-start -->
[![Apri nel Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=arozoire&repository=ha-homestead&category=integration)

In Home Assistant apri **Impostazioni → Marketplace**, cerca **HA Homestead** (o usa il pulsante qui sopra), scegli **Installa** e riavvia Home Assistant.

Il Marketplace è integrato in Home Assistant dalla 2026.11. Su una versione precedente (2025.6 o successiva) cercalo in HACS, scaricalo e riavvia.

<!-- ha-marketplace:exclude-end -->
Dopo l'installazione vai in *Impostazioni → Dispositivi e servizi → Aggiungi integrazione → HA Homestead*. Nella barra laterale compare **Giardino**.

## Domande frequenti

**Come gestisco l'orto in Home Assistant?**
Installa HA Homestead da **Impostazioni → Marketplace**: il pannello *Giardino* mette piante e aiuole su una mappa satellitare, con diario, attività e promemoria sul telefono, senza helper né automazioni. Un'IA può guidarti nella configurazione ([guida](docs/ai-assistant.md)).

**Posso tenere un diario di potature e trattamenti con meteo e fase lunare?**
Sì: ogni evento salva la fase lunare e il meteo dei giorni attorno (i tuoi sensori, altrimenti Open-Meteo); le attività pianificate (trattamenti, potature, semine) hanno il controllo meteo e il giorno migliore vicino.

**E il frutteto?**
Zona disegnata, alberi sulla mappa: scheda colturale (potatura, fioritura, raccolta), allerte gelo per rusticità, ore di freddo, impollinatori, annaffiature dei primi due anni.

**Spese e raccolti dell'orto?**
Sì: spese e vendite, raccolti con quantità, bilancio per anno e analisi pluriennali per coltura e zona.

**Semi e semine?**
Lotti con avviso età, *da seminare ora* sulle tue date di gelo, semine scalari, rotazione per aiuola.

**Dove sono i dati e come faccio il backup?**
In Home Assistant (`.storage/homestead.data`, nei backup di HA), foto nella cartella media. *Altro → 💾 Esporta JSON* o *🗜️ Esporta con le foto (.zip)*; *📂 Ripristina* accetta entrambi. Nessun account cloud.

## Sviluppo

I contributi sono benvenuti: leggi [CONTRIBUTING.md](CONTRIBUTING.md) (regole, mappa del progetto, checklist delle PR, in inglese) e, per gli agenti IA, [AGENTS.md](AGENTS.md).

```bash
pip install -r requirements_test.txt ruff
ruff check custom_components tests
pytest
```

## Roadmap

v1 piante + mappa + spese + attrezzi → v2 diario e calendario → v3 semi e rotazioni → v4 meteo e raccolto con indice di annata → v5 analisi e pubblicazione. Dettagli in [SPEC.md](SPEC.md).
