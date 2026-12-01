# Soldi · guida all'installazione

Web app per tenere traccia di entrate, uscite, risparmi e investimenti.
Funziona dal browser del PC e si installa sull'iPhone come un'app.
I pagamenti con Apple Pay vengono registrati da soli tramite Comandi Rapidi.

Tempo totale: circa 20 minuti, una volta sola. Tutto gratuito.

---

## 0. Prova la demo (facoltativo)

Apri `index.html` da un piccolo server locale (per esempio `python3 -m http.server` nella cartella)
e premi **Prova la demo**: vedi l'app con dati di esempio salvati solo nel browser.

---

## 1. Crea il database su Supabase

1. Vai su **supabase.com** → *Start your project* → accedi con GitHub.
2. **New project**: dai un nome (es. `soldi`), scegli una password del database (salvala) e la regione **Central EU (Frankfurt)**.
3. Quando il progetto è pronto apri **SQL Editor** → **New query**, incolla tutto il contenuto di `supabase/schema.sql` e premi **Run**.
   Deve comparire "Success. No rows returned".
4. Vai su **Project Settings → API** e copia:
   - **Project URL** (es. `https://abcdxyz.supabase.co`)
   - **anon public key** (una stringa lunga che inizia con `eyJ`)
5. Apri `config.js` e incolla i due valori tra gli apici.
6. *(Consigliato)* **Authentication → Providers → Email**: se non vuoi confermare la mail al primo accesso, disattiva **Confirm email**.
   Dopo aver creato il tuo account puoi anche disattivare **Allow new users to sign up** così nessun altro può registrarsi.

### Prezzi automatici di azioni e crypto

1. In Supabase apri **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Chiamala esattamente `quotes`.
3. Cancella il codice di esempio, incolla il contenuto di `supabase/functions/quotes/index.ts` e premi **Deploy**.

I prezzi arrivano da Yahoo Finance e vengono convertiti in euro. Nell'app usa i simboli di Yahoo:

| Cosa | Esempio |
|---|---|
| Azioni USA | `AAPL`, `MSFT` |
| Borsa di Milano | `ENI.MI`, `ISP.MI` |
| ETF su Xetra / Milano | `VWCE.DE`, `SWDA.MI` |
| Crypto | `BTC-EUR`, `ETH-EUR`, `SOL-EUR` |

Se un simbolo non si trova, cercalo su finance.yahoo.com e copia quello mostrato accanto al nome.

---

## 2. Metti online il sito con GitHub Pages

1. Su **github.com** → **New repository** → nome `soldi` → **Private** o **Public** → *Create*.
   (Con GitHub gratuito, Pages funziona sui repository **pubblici**. Il codice è visibile ma **i dati no**: stanno su Supabase e servono email e password.)
2. Nella pagina del repository: **Add file → Upload files**, trascina **tutti i file e le cartelle** di questo progetto (compreso `config.js` già compilato) e premi **Commit changes**.
3. **Settings → Pages** → *Source*: **Deploy from a branch** → branch **main**, cartella **/ (root)** → **Save**.
4. Dopo 1-2 minuti il sito è su `https://TUO-UTENTE.github.io/soldi/`.

### Installala sull'iPhone

1. Apri l'indirizzo con **Safari**.
2. Tocca **Condividi** → **Aggiungi alla schermata Home** → **Aggiungi**.
3. Apri l'icona "Soldi", crea l'account (email + password) e sei dentro. Resti collegato.

Dal PC basta aprire lo stesso indirizzo nel browser e accedere con le stesse credenziali.

---

## 3. Registra in automatico i pagamenti Apple Pay

Prima, nell'app apri **Altro → Apple Pay · Comandi Rapidi**: lì trovi l'URL, la tua **chiave** (p_token) e la anon key già pronti da copiare.

Sull'iPhone, nell'app **Comandi Rapidi**:

1. Tab **Automazione** → **+** (o *Nuova automazione*).
2. Scegli **Wallet** (su iOS 17-18 si chiama **Transazione**).
3. Seleziona le carte che vuoi tracciare, scegli **Esegui immediatamente** e disattiva *Notifica quando viene eseguita* se non la vuoi → **Avanti**.
4. **Nuova automazione vuota** → **Aggiungi azione** → cerca **Ottieni contenuti dell'URL**.
5. Nel campo URL incolla: `https://TUO-PROGETTO.supabase.co/rest/v1/rpc/add_wallet_tx`
6. Tocca la freccia per espandere l'azione:
   - **Metodo**: `POST`
   - **Intestazioni** → *Aggiungi nuova intestazione*:
     - `apikey` → la tua anon key
     - `Content-Type` → `application/json`
   - **Corpo della richiesta**: `JSON`, poi aggiungi 4 campi di tipo **Testo**:
     - `p_token` → la chiave copiata dall'app
     - `p_amount` → tocca il valore, scegli la variabile **Input comando** e poi toccala di nuovo e scegli **Importo**
     - `p_merchant` → **Input comando** → **Esercente**
     - `p_card` → **Input comando** → **Carta**
7. *(Facoltativo)* aggiungi l'azione **Mostra notifica** con il testo *Contenuti dell'URL* per avere la conferma "importo + categoria" dopo ogni pagamento.
8. **Fine**.

Paga con Apple Pay: il movimento compare nell'app. Se l'esercente non è conosciuto lo trovi come **da classificare**:
tocca il movimento, scegli la categoria e lascia la spunta **Usa sempre questa categoria**. Dalla volta dopo sarà automatico.

**Da sapere**
- L'automazione parte quando avvicini il telefono o l'orologio al POS. Per acquisti online con Apple Pay di solito non scatta: aggiungili con il pulsante **+**.
- Ogni tanto iOS può non eseguire l'automazione: puoi sempre aggiungere il movimento a mano.
- La chiave `p_token` permette solo di **aggiungere** spese, non di leggere i tuoi dati. Se la perdi, in **Altro** puoi rigenerarla.

---

## Come funziona il risparmio

- **Quota fissa**: ogni volta che registri un'entrata (stipendio, arbitraggio, altro), l'app calcola la percentuale scelta (di base 20%) da mettere subito da parte.
- **Avanzo extra**: entrate − uscite − quota. Se è positivo è risparmio in più; se è negativo l'app ti avvisa che le spese stanno intaccando la quota.
- **Fondo risparmi**: saldo iniziale + quanto hai risparmiato ogni mese dal mese di partenza.
- **Obiettivi**: si riempiono in ordine di priorità con il fondo risparmi.

Imposta percentuale, saldo iniziale e mese di partenza in **Altro → Risparmio**.

## Spese ricorrenti

In **Altro → Spese e entrate ricorrenti** aggiungi affitto, abbonamenti, bollette fisse o lo stipendio:
vengono registrati da soli il giorno indicato, la prima volta che apri l'app da quel giorno in poi.

## Aggiornare l'app

Per modificare il sito carica di nuovo i file cambiati su GitHub. Sull'iPhone chiudi e riapri l'app per vedere la nuova versione.

## File

```
index.html, app.js, styles.css   l'app
config.js                        i dati del tuo progetto Supabase
manifest.webmanifest, sw.js      installazione come app e avvio veloce
icons/                           icone
supabase/schema.sql              database (da eseguire una volta)
supabase/functions/quotes/       funzione per i prezzi di borsa e crypto
```
