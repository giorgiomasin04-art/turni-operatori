# Turni Operatori

Una piccola PWA mobile per consultare i turni di una squadra.

## Uso da telefono

1. Pubblica questa cartella su un normale hosting statico con HTTPS (per esempio Render, GitHub Pages, Netlify o Cloudflare Pages).
2. Apri l'indirizzo dal telefono.
3. Dal menu del browser scegli **Aggiungi alla schermata Home**: l'app si aprira' come una normale applicazione.

I turni, il profilo e i file caricati vengono conservati solamente nel browser del telefono. L'app usa l'archivio del browser, che offre molto piu' spazio del salvataggio base; dalla schermata **Importa** puoi toccare **Conserva i file** per chiedere al telefono di proteggere l'archivio dalla pulizia automatica.

## Caricare la programmazione mensile

Dalla voce **Importa** si possono caricare PDF, CSV o JSON. Per il PDF esportato direttamente dalla programmazione, l'app estrae le righe di tutti gli operatori e mostra una tendina con nome e cognome. L'operatore e' identificato dalla matricola quando presente, quindi persone con lo stesso nome non si confondono. Scegliendo un collega si visualizza il suo calendario; toccando una giornata, l'app mostra soltanto i colleghi con lo stesso orario e lo stesso tipo di servizio.

Un PDF fotografato o scannerizzato non contiene testo leggibile: per quello serve il CSV. Il CSV deve avere almeno `data` e `nome`; le colonne utili sono:

```text
data,nome,matricola,codice,inizio,fine,servizio
2027-01-04,Mario Rossi,123,VIG001,07:00,13:00,Mestre pattuglia
```

Per visualizzare chi lavora con un operatore, inserisci nel medesimo file anche le righe degli altri operatori. Toccando il giorno, l'app mostra soltanto chi ha sia lo stesso orario sia lo stesso servizio o codice turno.

## Primo avvio

Il calendario è volutamente vuoto: completa il profilo e importa il PDF o il CSV dal telefono. I dati caricati non vengono inviati al sito.
