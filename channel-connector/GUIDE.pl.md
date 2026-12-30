# Przewodnik po konektorze kanału sprzedaży

Jak konektor marketplace'u współpracuje z ofertami w Cmssy: kto co robi, jakiego zakresu wymaga każde
wywołanie, co wysyła każdy krok i jak wrócić do pracy po utraconej odpowiedzi. [README](./README.md)
opisuje kod przykładu. Wersja angielska: [GUIDE.md](./GUIDE.md).

> API ofert (`listing`) jest dostępne we wszystkich workspace’ach. Każda integracja wymaga nadania uprawnień.
> Brak pola `listing` oznacza niezgodną wersję API. Samo pole w schemacie nie gwarantuje dostępu.
> Demo działa lokalnie.
>
> Operator z uprawnieniami `integrations:view` i `models:view` może wykonać `query { listing { commandsEnabled } }`.
> W razie odmowy sprawdź wybrany workspace i uprawnienia operatora. `false` oznacza
> wyłączenie poleceń. Próba wykonania polecenia zwróci wtedy `UNAVAILABLE`.
>
> `doctor` wymaga konta przypisanego do integracji dla sprzedaży
> i dla ofert oraz zakresów na połączeniu i na kluczu.
>
> Użyj osobnego, pustego workspace’u testowego i nowego konta testowego. Marketplace w przykładzie jest
> symulatorem na dysku, ale `sync` zapisuje dane w Cmssy. Może zastąpić całą deklarację możliwości
> i drzewo kategorii konta oraz potwierdzić wykonanie prawdziwych poleceń w symulatorze.

## Dwie role

| | Operator | Konektor |
| --- | --- | --- |
| Loguje się | Sesją w panelu Cmssy | `Authorization: Bearer ci_...`, kluczem jednej integracji |
| Decyduje | Co wystawić, za ile i w jakiej ilości. Rozstrzyga też niejasne wyniki operacji | O niczym |
| Robi | Konfiguruje konta, zatwierdza treść, zleca polecenia, rozstrzyga nieznane wyniki | Wykonuje polecenia na marketplace'ie i zgłasza to, co odczytał |

Konektor nigdy nie przechowuje poświadczeń operatora. Kroku oznaczonego niżej jako **operator** nie da
się wykonać kluczem, niezależnie od jego zakresów. Gdy konektorowi brakuje uprawnienia, nadaje je
operator. Konektor nie omija tego ograniczenia.

## Przebieg

```mermaid
sequenceDiagram
  autonumber
  participant O as Operator
  participant C as Cmssy
  participant K as Connector
  participant M as Marketplace
  O->>C: createAccount, assignListingIntegration
  K->>C: effectiveCapabilities(accountId)
  C-->>K: assignmentRevision, declarationRevision
  K->>C: announceCapabilities
  K->>C: reportCategories, page by page
  O->>C: requestSchema(categoryId, version)
  K->>C: schemaRequests
  K->>M: read the category schema
  K->>C: reportSchema
  O->>C: approveContentMapping, ensureDraft, saveDraft, validate
  O->>C: publish with the approved revisions
  K->>C: openCommands
  K->>C: claimCommand
  C-->>K: leaseToken for 300 s, payload
  K->>M: create the offer under a request key
  K->>M: read the offer back
  K->>C: reportCommand SUCCEEDED with the offer key and observedPrice
  Note over K,M: Answer lost - read by request key, never write again
  Note over O,C: Lease ran out or UNKNOWN - operator runs reconcileCommand
  O->>C: stockState, setStockPolicy
  K->>C: observeStock
  O->>C: read stockState again
  O->>C: updateStock
  K->>C: claimCommand, then reportCommand with observedStock
  M-->>K: a sale
  K->>C: salesImport.import with the offer key and soldAt
  O->>C: end
  K->>C: claimCommand, then reportCommand SUCCEEDED
```

## Uruchom przykład

Użyj Node.js 22.12 lub nowszego. Po pobraniu kodu demo i testy zgodności działają bez konta i sieci.

```sh
git clone https://github.com/cmssy-io/examples.git
cd examples/channel-connector
npm ci
npm run demo
npm run conformance
```

Do pracy z API zbuduj `@cmssy/core/commerce` z przypiętej wersji SDK. Użyj pnpm 11.1.2.
Uruchom poniższe polecenia w tym samym terminalu. Po każdym `npm ci` zainstaluj archiwum ponownie.

```sh
example="$PWD"
build_dir="$(mktemp -d)"
git clone https://github.com/cmssy-io/cmssy-sdk.git "$build_dir/sdk"
cd "$build_dir/sdk"
git checkout --detach 8f89625596467e8c9da6775a51f241240be511c3
pnpm install --frozen-lockfile
pnpm --filter @cmssy/core build
cd packages/core
pnpm pack --pack-destination "$build_dir"
cd "$example"
npm install --no-save "$build_dir"/cmssy-core-*.tgz
```

Przejdź do [konfiguracji operatora](#konfiguracja-operator). Następnie ustaw zmienne środowiskowe
albo zapisz je w lokalnym pliku `.env` z uprawnieniami `600`. Chroń także katalog `.state/`.
Zawiera dane symulatora i dziennik z tokenami dzierżaw.

| Zmienna | Wartość |
| --- | --- |
| `CMSSY_API_URL` | Adres API integracji z końcówką `/graphql` przez HTTPS. HTTP tylko lokalnie, np. `http://127.0.0.1:4000/graphql` |
| `CMSSY_TOKEN` | Klucz integracji (`ci_`). Wskazuje swój workspace, więc żaden inny nagłówek nie jest potrzebny |
| `CMSSY_ACCOUNT_ID` | `SalesAccount.id` od operatora, 24 znaki szesnastkowe. To nie jest ID sprzedawcy na marketplace'ie |

```sh
npm run doctor && npm run sync
```

Klucz nie pozwala wyświetlić listy kont. Skopiuj ID konta ze szczegółów możliwości w ustawieniach
integracji albo z wyniku `createAccount`. Użyj adresu API serwera, pomijając ścieżkę `/public/…`.

`doctor` sprawdza dostęp bez zapisu. Na nowym koncie spodziewaj się `MISSING` i ostrzeżenia
o deklaracji. `sync` zastąpi ją i prześle kategorie. Po ponownym `npm run doctor` sprawdź wersje
kontraktów 1, 2 i 3. Powtórzenie `sync` od razu bez zmian nie powinno skutkować ponowną publikacją.

### Co obsługuje CLI

| Krok | CLI | Dokumentacja |
| --- | --- | --- |
| Sprawdzenie dostępu i możliwości bez zapisu | `npm run doctor` | Zapytania z sekcji [Zakresy](#zakresy) |
| Ogłoszenie możliwości, zgłoszenie kategorii i zamówionych schematów, wykonanie do 20 otwartych poleceń | `npm run sync` | Sekcje 1-6 |
| Przekazanie odczytu stanu | `npm run sync -- observe LISTING_ID OFFER_ID` | Sekcja 5 |
| Wysłanie jednego przebiegu importu ofert | `npm run sync -- import "$SESSION_JSON" PASS` | Sekcja 7 |
| Import jednej sprzedaży | `npm run sync -- sale SALE_ID` | Sekcja 8 |
| `PAUSE`, `RESUME`, oferty z wariantami | Przykład ich nie deklaruje | Tylko kontrakt GraphQL |
| Deklaracja samego kontraktu 1 | Przykład jej nie wysyła | [Adapter tylko z kontraktem 1](#adapter-tylko-z-kontraktem-1) |
| Sygnały (`listing.command`, `listing.changed`) | Nieużywane, `sync` odpytuje | Sekcja 9 |
| Każdy krok operatora | Nigdy | Panel Cmssy albo sesja |

### Diagnostyka

`doctor` zgłasza `PASS`, `WARN`, `FAIL` albo `UNVERIFIED`. Przy `FAIL` kończy się błędem.
`listings:import` i `catalog:content` pozostają `UNVERIFIED`. Pierwszy zakres sprawdzisz przez
wysłanie strony importu, drugi przez zapytanie `listing.content` dla oferty z zatwierdzonym
mapowaniem lub przejęcie `PUBLISH` albo `UPDATE_CONTENT`.

| Objaw | Przyczyna | Co zrobić |
| --- | --- | --- |
| Konfiguracja odrzucona | Adres poza lokalnym komputerem nie używa HTTPS, nie kończy się na `/graphql` albo zawiera poświadczenia | Popraw `CMSSY_API_URL` |
| Brak SDK lub `This @cmssy/core lacks listings` | `npm ci` uruchomiono po instalacji SDK | Zainstaluj archiwum ponownie |
| `Cannot query field "listing"` | Serwer nie obsługuje ofert | Sprawdź adres i wersję API |
| `UNAUTHORIZED` "Invalid integration token" | Klucz jest nieważny lub połączenie wyłączone | Operator sprawdza połączenie i ważność klucza |
| `FORBIDDEN` "Operation outside integration scope" | Niedozwolona operacja lub pole | Sprawdź zapytanie i zakresy na połączeniu oraz kluczu |
| `FORBIDDEN` "Listing access denied" | Niewłaściwy workspace lub konto albo brak uprawnień | Operator sprawdza dostęp do ofert, `CMSSY_ACCOUNT_ID`, `listingIntegrationId` i oba zestawy zakresów |
| Status `MISSING` | W tym przypisaniu nic jeszcze nie ogłoszono | `npm run sync` |
| Status `WITHDRAWN` | Ostatnia deklaracja była pusta | Ogłoś ponownie |
| `UNAVAILABLE` przy `openCommands` | Polecenia ofert są wyłączone | Przestań. Operator sprawdza `commandsEnabled`. Konektor ich nie włączy |
| `STALE_ASSIGNMENT` | Operator zmienił przypisanie konta | Odczytaj `effectiveCapabilities` ponownie i użyj nowego `assignmentRevision` |
| `FORBIDDEN` tylko przy przejmowaniu `PUBLISH` lub `UPDATE_CONTENT` | Brak `catalog:content` na połączeniu albo kluczu | Operator go nadaje |
| Operator dostaje `UNSUPPORTED_CAPABILITY` | Operacja i rodzaj nie są zadeklarowane albo brakuje kontraktu ceny lub stanu | Ogłoś je |
| `validate` operatora odpowiada `STALE` | Kategorie albo schemat potwierdzono ponad 24 godziny temu | `npm run sync`, potem operator `requestSchema`, następnie ponownie `npm run sync` |
| `updateStock` operatora odpowiada `UNAVAILABLE` | Brak odczytu stanu z ostatnich 15 minut | `npm run sync -- observe LISTING_ID OFFER_ID` |
| Linia sprzedaży `UNCERTAIN_TIME` | `soldAtPrecision` pominięte albo `UNKNOWN` | Dla kolejnych sprzedaży podaj rzeczywistą precyzję, jeśli ją znasz |

## Zakresy

Zakres musi być na połączeniu **i** na kluczu. Klucz może wybrać tylko pola wymienione tutaj.
Wszystko inne jest odrzucane, także wtedy, gdy ten sam typ jest czytelny dla operatora.

| Operacja | Minimalny zakres | Pola, które klucz może wybrać |
| --- | --- | --- |
| `listing.effectiveCapabilities` | `listings:read` albo `listings:schema` | `status contractVersion priceContractVersion stockContractVersion assignmentRevision declarationRevision operations { operation kinds }` |
| `listing.announceCapabilities` | `listings:schema` | Te same |
| `listing.schemaRequests` | `listings:schema` | `generation assignmentRevision nextCursor items { categoryId version requestRevision }` |
| `listing.reportCategories` | `listings:schema` | `generation page complete` |
| `listing.reportSchema` | `listings:schema` | `version digest conflict` |
| `listing.content` | `catalog:content` | `contractVersion contentRevision locale title description media attributes { key value }` |
| `listing.openCommands`, `listing.command` | `listings:commands` | Tylko `openCommands` zwraca stronę `nextCursor items { ... }`. `command` zwraca jeden wynik. Pola obu `commandId listingId accountId operation contractVersion assignmentRevision listingRevision status attempt leaseUntil retryAfter error { code field }` |
| `listing.claimCommand` | `listings:commands`, a dla `PUBLISH` i `UPDATE_CONTENT` także `catalog:content` | `leaseToken payload command { ... }` |
| `listing.reportCommand` | `listings:commands` | Pola polecenia |
| `listing.observeStock` | `listings:commands` i ogłoszony kontrakt stanu 3 | Zwraca `Boolean` |
| `listing.submitImportPage` | `listings:import` na kluczu. Połączenie ma też `listings:sync` | `sessionId pass nextPage complete` |
| `salesImport.check`, `result`, `import` | `sales:import` | Pola sprzedaży. Z `offerSource` tylko `status` |
| Sygnał `listing.command` | `listings:commands` | Sekcja 9 |
| Sygnał `listing.changed` | `events:read` i `listings:read` | Sekcja 9 |

Samo `listings:commands` nie pozwala odczytać możliwości. Dodaj `listings:read` albo `listings:schema`.
Do wszystkiego, co robi przykład, nadaj `listings:schema`, `listings:commands`, `catalog:content`,
`listings:import`, `listings:sync` i `sales:import`.

Osoba nadająca zakres musi mieć poniższe uprawnienia. Zakresy ofert nie dodają niczego do tego, co
klucz może zrobić w pozostałej części API:

| Zakres | Nadający potrzebuje |
| --- | --- |
| `listings:read`, `listings:schema` | `models:view` |
| `listings:import`, `listings:sync` | `models:view`, `models:edit` |
| `listings:commands` | `models:view`, `models:edit`, `models:publish` |
| `catalog:content` | `models:view`, `media:view` |
| `sales:import` | `orders:view`, `orders:manage` |

**Tylko operator:** `listing.commandsEnabled`, `salesImport.createAccount`, `assignAccount`, `assignListingIntegration`,
`listing.approveContentMapping`, `requestSchema`, `ensureDraft`, `saveDraft`, `validate`,
`setPricePolicy`, `setStockPolicy`, `publish`, `update`, `updatePrice`, `updateStock`, `pause`,
`resume`, `end`, `startImport`, `reviewImport`, `freezeImport`, `activateImport`, `cancelImport`,
`reconcileCommand`, `createSignalEndpoint`, `setSignals`.

## Konfiguracja (operator)

1. Utwórz kanał sprzedaży. W nim zapisywane są zaimportowane zamówienia i z niego liczona jest cena
   oferty.
2. W Settings → Headless → Integrations dodaj połączenie i klucz. Nadaj zakresy obu.
3. Zarejestruj konto sprzedawcy. `account` to stałe ID sprzedawcy na marketplace'ie, nie nazwa
   wyświetlana. `integrationId` w przypisaniu to połączenie importujące sprzedaż i wymaga
   `sales:import`.
4. Przypisz integrację ofert. To drugie, osobne przypisanie tego samego konta.

W sesji operatora odczytaj `integrationId` przez `Connections`. Użyj tego samego ID w obu
przypisaniach. Wykonaj operacje po kolei. Przekaż ID utworzonego kanału jako `channelId`.
W operacji `AssignListings` użyj `id` i `revision` z `createAccount`.

```graphql
query Connections {
  integration { list { id name enabled effectiveScopes } }
}

mutation Channel {
  salesChannel { create(input: { key: "marketplace", name: "Marketplace" }) { id key } }
}

mutation Account($channelId: ID!, $integrationId: ID) {
  salesImport {
    createAccount(
      marketplace: "demo-market"
      account: "seller-1"
      assignment: { name: "Demo Market", channelId: $channelId, integrationId: $integrationId }
    ) { id revision }
  }
}

mutation AssignListings($id: ID!, $revision: Int!, $integrationId: ID) {
  salesImport {
    assignListingIntegration(id: $id, expectedRevision: $revision, integrationId: $integrationId) {
      id revision listingIntegrationId listingAssignmentRevision
    }
  }
}
```

`id` to `CMSSY_ACCOUNT_ID`. `assignListingIntegration` działa na koncie bez ofert. Gdy oferty istnieją,
odpowiada `CONFLICT` z powodem `LISTING_TAKEOVER_REQUIRED`: przejmij katalog importem (sekcja 7).
Przekaż `integrationId: null`, żeby odłączyć. Każda zmiana podnosi `listingAssignmentRevision`,
a wszystko, co poprzednie przypisanie zadeklarowało lub zostawiło otwarte, przestaje się liczyć dla
nowego.

## Kontrakt

W wywołaniach ofert wymagających `assignmentRevision` użyj wartości zwróconej przez
`effectiveCapabilities`. Przy `submitImportPage` wystarczy identyfikator sesji importu do wskazania
konta. Sprzedaż identyfikuje sprzedawcę parą `marketplace` i `account`.

Przykłady pokazują format GraphQL. W SDK wywołaj `listings.announceCapabilities(input)` bez
dodatkowego opakowania. `claimCommand` dekoduje dane do `payload.fields`, `payload.offer`,
`payload.price` i `payload.stock` zależnie od operacji. Jeśli `payload.usable` jest fałszywe,
zgłoś `REJECTED` z `UNSUPPORTED` bez wykonywania polecenia na marketplace.

### 1. Możliwości

```graphql
query Capabilities($accountId: ID!) {
  listing {
    effectiveCapabilities(accountId: $accountId) {
      status contractVersion priceContractVersion stockContractVersion
      assignmentRevision declarationRevision
      operations { operation kinds }
    }
  }
}

mutation Announce($input: AnnounceListingCapabilitiesInput!) {
  listing { announceCapabilities(input: $input) { status declarationRevision } }
}
```

```json
{
  "input": {
    "accountId": "665f1c2ab7e4d90012ab34cd",
    "contractVersion": 1,
    "assignmentRevision": 1,
    "expectedRevision": 0,
    "priceContractVersion": 2,
    "stockContractVersion": 3,
    "operations": [
      { "operation": "PUBLISH", "kinds": ["SIMPLE"] },
      { "operation": "UPDATE_CONTENT", "kinds": ["SIMPLE"] },
      { "operation": "UPDATE_PRICE", "kinds": ["SIMPLE"] },
      { "operation": "UPDATE_STOCK", "kinds": ["SIMPLE"] },
      { "operation": "END", "kinds": ["SIMPLE"] },
      { "operation": "IMPORT", "kinds": ["SIMPLE"] }
    ]
  }
}
```

- Lista zastępuje całą deklarację. Pusta lista wycofuje wszystko.
- `PUBLISH` wymaga `END` dla tego samego rodzaju. Rodzaje to `SIMPLE` i `VARIANT`.
- `priceContractVersion: 2` wymaga `PUBLISH` albo `UPDATE_PRICE`. `stockContractVersion: 3` wymaga
  `UPDATE_STOCK` i warunkowego zapisu ilości na marketplace'ie.
- `expectedRevision` to bieżące `declarationRevision`, za pierwszym razem `0`. Ta sama deklaracja
  wysłana ponownie po utraconej odpowiedzi zwraca zapisaną. `STALE_REVISION` niesie
  `extensions.currentRevision`.
- Deklaracja niczego nie nadaje i niczego nie dowodzi. Deklaruj tylko to, co adapter potrafi.

### 2. Kategorie

```graphql
mutation Categories($accountId: ID!, $assignmentRevision: Int!, $page: JSON!) {
  listing {
    reportCategories(accountId: $accountId, assignmentRevision: $assignmentRevision, contractVersion: 1, page: $page) {
      generation page complete
    }
  }
}
```

```json
{
  "snapshotId": "2026-12-28T10:00:00Z",
  "baseGeneration": 0,
  "mode": "FULL",
  "page": 0,
  "last": true,
  "items": [
    { "id": "home", "name": "Home", "parentId": null, "schemaVersion": null },
    { "id": "mugs", "name": "Mugs", "parentId": "home", "schemaVersion": "2026-01" }
  ],
  "removedIds": []
}
```

- `baseGeneration` to `generation` zwracane przez `schemaRequests`. Każda zatwierdzona migawka
  podnosi je o jeden.
- Strony idą po kolei od 0, najwyżej 100 pozycji na stronę, 200 stron i 10 000 kategorii. Migawka
  nieukończona przez 15 minut przepada.
- `FULL` zastępuje drzewo i nie przyjmuje `removedIds`. `DELTA` dodaje, zmienia i usuwa.
- Każdy rodzic musi być w drzewie. Każdy liść potrzebuje `schemaVersion`.
- Ta sama strona wysłana ponownie jest bezpieczna. Inna strona pod tym samym `snapshotId` i numerem
  to `CONFLICT`.
- Zgłaszaj co najmniej raz na dobę. Po 24 godzinach drzewo uznaje się za nieaktualne i operator nie
  może publikować.

### 3. Schematy

Po pierwszym `sync` operator zamawia schemat kategorii kubków, podając aktualne przypisanie konta.

```graphql
mutation RequestMugs($accountId: ID!, $assignmentRevision: Int!) {
  listing {
    requestSchema(accountId: $accountId, assignmentRevision: $assignmentRevision, categoryId: "mugs", version: "2026-01")
  }
}
```

Ponownie uruchom `npm run sync`. Konektor czyta kolejkę i przesyła schemat.

```graphql
query SchemaRequests($accountId: ID!, $after: String) {
  listing {
    schemaRequests(accountId: $accountId, first: 100, after: $after) {
      generation assignmentRevision nextCursor
      items { categoryId version requestRevision }
    }
  }
}

mutation Schema($accountId: ID!, $assignmentRevision: Int!, $categoryId: String!, $version: String!, $requestRevision: Int!, $schema: JSON!) {
  listing {
    reportSchema(accountId: $accountId, assignmentRevision: $assignmentRevision, contractVersion: 1, categoryId: $categoryId, version: $version, requestRevision: $requestRevision, schema: $schema) {
      version digest conflict
    }
  }
}
```

```json
{
  "fields": [
    { "id": "material", "label": "Material", "type": "ENUM", "required": true,
      "options": [{ "id": "ceramic", "label": "Ceramic" }, { "id": "glass", "label": "Glass" }] },
    { "id": "capacity", "label": "Capacity", "type": "INTEGER", "unit": "ml", "required": false, "min": 50, "max": 2000 }
  ]
}
```

- Typy: `TEXT`, `INTEGER`, `DECIMAL`, `BOOLEAN`, `ENUM`, `MULTI_ENUM`. Od 1 do 200 pól, łącznie 5000
  opcji, 512 KB. ID pól składają się z liter, cyfr, `-` i `_`. `unit`, `min` i `max` należą do liczb,
  `maxLength` do tekstu, `options` do typów wyliczeniowych. `requiredWhen` przyjmuje
  `{ field, operator: EQ | NEQ | IN, values }`.
- `version` musi być bieżącym `schemaVersion` kategorii, inaczej `STALE_REVISION`. Odpowiedź, o którą
  nikt nie prosił, to `NOT_FOUND`.
- Jedna wersja ma jedną treść. Inna treść dla znanej wersji zwraca `conflict: true` i operator traci
  schemat. Żeby zmienić schemat, zgłoś kategorię z nowym `schemaVersion`.

### 4. Treść, publikacja i cena

Na koncie testowym przygotuj opublikowany produkt bez wariantów ze śledzeniem stanu, unikatowym
SKU `QA-MUG` i ceną w kanale. Operator wykonuje następujące kroki.

1. W `contentModels` wybierz model produktu, język i pole tytułu. Przez `approveContentMapping`
   zatwierdź dostępne pola, w tym atrybut o kluczu `sku`, jeśli model udostępnia SKU.
2. Wywołaj `ensureDraft` z ID produktu w polu `recordId` i unikatowym `clientKey`. Zachowaj
   `listingId` i `listingRevision`. Odczytaj `requirements` dla `mugs` i podstaw aktualne
   `digest` i `assignmentRevision` do przykładowego `selection` poniżej.
3. Wyślij `saveDraft` z bieżącym `expectedRevision`. Sprawdź wynik `validate` i popraw błędy.
   Przykład deklaruje kontrakt cenowy 2. Odczytaj `priceState` przed publikacją. Przy domyślnym
   `INHERIT` podaj `priceRevision` jako `expectedPriceRevision` już przy pierwszej publikacji.
   Pominięcie tej wartości daje `STALE_REVISION`. Aby opublikować bez ceny, wybierz jawnie `EXTERNAL`.
4. Wywołaj `publish` z bieżącymi `expectedRevision`, `assignmentRevision`, `expectedValidationRevision`
   i nowym `clientKey`. Przy cenie dołącz świeże `expectedPriceRevision`. Uruchom `npm run sync`
   i sprawdź `SUCCEEDED` przez `commandStatus`. Zapisz `externalOfferId` z `listing.detail`.

```json
{
  "categoryId": "mugs",
  "schemaVersion": "2026-01",
  "schemaDigest": "...",
  "assignmentRevision": 1,
  "bindings": [{ "fieldId": "material", "mode": "SET", "type": "ENUM", "values": ["ceramic"] }]
}
```

Konektor otrzymuje zatwierdzoną treść przy przejęciu polecenia. Może też ją odczytać zapytaniem.

```graphql
query Content($accountId: ID!, $listingId: ID!, $expected: String) {
  listing {
    content(accountId: $accountId, listingId: $listingId, expectedContentRevision: $expected) {
      contractVersion contentRevision locale title description media
      attributes { key value }
    }
  }
}
```

`media` zawiera publiczne adresy URL. `UNAVAILABLE` oznacza brak zatwierdzonego mapowania,
nieopublikowany produkt, zakończoną ofertę albo media, które nie są publiczne. `STALE_REVISION`
oznacza, że treść zmieniła się od `expectedContentRevision`.

Otwarte polecenia, przejęcie i raport:

```graphql
query Open($accountId: ID!, $after: String) {
  listing {
    openCommands(accountId: $accountId, first: 20, after: $after) {
      nextCursor
      items { commandId listingId operation status contractVersion assignmentRevision listingRevision attempt leaseUntil retryAfter }
    }
  }
}

mutation Claim($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $contractVersion: Int!) {
  listing {
    claimCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, contractVersion: $contractVersion) {
      leaseToken payload
      command { commandId status attempt leaseUntil }
    }
  }
}

mutation Report($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $contractVersion: Int!, $leaseToken: String!, $namespace: String, $externalOfferId: String, $observedPrice: ListingImportPriceInput) {
  listing {
    reportCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, contractVersion: $contractVersion, leaseToken: $leaseToken, outcome: "SUCCEEDED", namespace: $namespace, externalOfferId: $externalOfferId, observedPrice: $observedPrice) {
      commandId status error { code field }
    }
  }
}
```

`openCommands` zwraca polecenia `PENDING`, `CLAIMED` i `UNKNOWN` bieżącego przypisania. Przejąć można
tylko `PENDING`. Trzy liczby z wylistowanego polecenia odeślij bez zmian. Ładunek publikacji z ceną:

```json
{
  "price": { "amountMinor": 1230, "currency": "PLN", "priceRevision": "...", "taxRate": 23, "observed": null },
  "categoryId": "mugs",
  "schemaVersion": "2026-01",
  "schemaDigest": "...",
  "values": [{ "fieldId": "material", "type": "ENUM", "values": ["ceramic"], "unit": null, "source": "SET" }],
  "clearFields": [],
  "content": { "contractVersion": 1, "contentRevision": "...", "locale": "en", "title": "QA Mug", "description": null, "media": [], "attributes": [] }
}
```

| Operacja | Ładunek | `SUCCEEDED` musi nieść |
| --- | --- | --- |
| `PUBLISH` | Treść, kategoria, wartości, `price` w kontrakcie 2 | `namespace`, `externalOfferId`, w kontrakcie 2 `observedPrice` |
| `UPDATE_CONTENT` | To samo bez `price`, plus klucz oferty | Nic więcej |
| `UPDATE_PRICE` | `price` i klucz oferty | `observedPrice` |
| `UPDATE_STOCK` | `stock` i klucz oferty | `observedStock` |
| `PAUSE`, `RESUME`, `END` | Klucz oferty | Nic więcej |

- Rozstrzyga `contractVersion` polecenia: 1 zwykłe, 2 z ceną, 3 z ilością. Obserwacja przy innej
  wersji albo innym wyniku to `INVALID_INPUT`.
- `namespace` (do 64 znaków) i `externalOfferId` (do 256) to klucz oferty, z rozróżnieniem wielkości
  liter i unikalny w ramach konta. Po `PUBLISH` Cmssy wysyła go z każdym poleceniem. Odesłany
  w późniejszym raporcie musi się zgadzać.
- `amountMinor` to cena brutto jednej sztuki w jednostkach podrzędnych, dodatnia liczba całkowita.
- `observedPrice` to `{ amountMinor, currency, observedAt }` odczytane z marketplace'u **po** zapisie,
  z `observedAt` nie wcześniejszym niż przejęcie. Nigdy nie odsyłaj wartości z żądania. Inna kwota
  jest zapisywana jako konflikt ceny i zapisy ceny stają, dopóki operator go nie rozwiąże.
- `price.observed` w `UPDATE_PRICE` to `{ amountMinor, currency }`, czyli cena ostatnio odczytana
  przez Cmssy, albo `null` przy pierwszej jawnej zmianie ceny ręcznej. Przed zapisem odczytaj cenę
  z marketplace'u:
  - Cena równa docelowej: nie wysyłaj zapisu, zgłoś `SUCCEEDED` z odczytem jako `observedPrice`.
  - `observed` to `null`: zapisz. Nie ma z czym porównać.
  - Cena równa `observed`: zapisz.
  - Cokolwiek innego, także inna waluta: sprzedawca ją zmienił. Nic nie zapisuj i zgłoś `REJECTED`
    z `errorCode` `REJECTED`. Przykład nazywa to lokalnie `PRICE_CONFLICT`.
  - Brak `observed` albo błędny kształt to `REJECTED` bez odczytu.

  Sprzedawca może zmienić cenę między odczytem a zapisem. Automat wymaga warunkowego zapisu
  lub gwarancji, że tylko jeden system może zmieniać cenę. Po sukcesie adapter dla tego samego
  klucza zwraca zapisane potwierdzenie. Przy odmowie porównania adapter nie zapisuje potwierdzenia.
  Konektor utrwala odmowę i ponawia tylko raport. Skan nie zmienia cen. Publikacja v2 może
  ustawić cenę początkową.
- Pozostałe wyniki: `REJECTED` z `errorCode` `INVALID_FIELD` (i `field`, ID pola oferty),
  `UNSUPPORTED`, `RATE_LIMITED` (i `retryAfterSeconds`, od 1 do 86400), `REJECTED` albo `UNAVAILABLE`;
  albo `UNKNOWN`. Odrzucenie przywraca ofercie poprzedni zamiar, a polecenie czekające za odrzuconym
  kończy się błędem `DEPENDENCY_FAILED`.

### 5. Stan magazynowy, także zero

Operator odczytuje `stockState.stockRevision`, po czym wywołuje `setStockPolicy` z tą wersją.
Wybierz `SHARED` dla produktu testowego. Przy domyślnym `EXTERNAL` Cmssy nie steruje stanem.
Sama zmiana zasad nie wysyła polecenia.

```graphql
query Stock($accountId: ID!, $listingId: ID!) {
  listing {
    detail(accountId: $accountId, listingId: $listingId) { listingRevision assignmentRevision externalOfferId }
    stockState(accountId: $accountId, listingId: $listingId) {
      mode stockRevision observedQuantity desiredQuantity blockedReason
    }
  }
}

mutation EnableSharedStock($accountId: ID!, $listingId: ID!, $revision: String!) {
  listing {
    setStockPolicy(accountId: $accountId, listingId: $listingId, expectedStockRevision: $revision, mode: "SHARED", automatic: false) {
      mode stockRevision
    }
  }
}
```

Przekaż odczyt przez `npm run sync -- observe LISTING_ID OFFER_ID`. Operator ponownie sprawdza
`stockState`. Jeśli ilości się różnią i nie ma blokady, zleca `updateStock` z **nowym**
`expectedStockRevision`, bieżącymi `expectedRevision` i `assignmentRevision` oraz unikatowym
`clientKey`. Uruchom `npm run sync`. Sprawdź, czy `observedQuantity` odpowiada żądanej ilości.

Tak wygląda odczyt przesłany przez konektor.

```graphql
mutation Observe($accountId: ID!, $assignmentRevision: Int!, $listingId: ID!, $namespace: String!, $externalOfferId: String!, $observedStock: ListingStockObservationInput!, $through: DateTime) {
  listing {
    observeStock(accountId: $accountId, assignmentRevision: $assignmentRevision, listingId: $listingId, namespace: $namespace, externalOfferId: $externalOfferId, observedStock: $observedStock, salesReconciledThrough: $through)
  }
}
```

```json
{ "observedStock": { "quantity": 7, "observedAt": "2026-12-28T10:00:00.000Z", "sourceVersion": "v41" } }
```

- `sourceVersion` to wersja ilości po stronie marketplace'u. Zmienia się przy każdej zmianie ilości.
  Ta sama wersja z inną ilością jest odrzucana.
- Odczyt starszy niż 15 minut to `STALE_REVISION`. Tak samo odczyt starszy od ostatnio zapisanego.
- `salesReconciledThrough` stwierdza, że każda sprzedaż do tej chwili jest zaimportowana. Jeśli nie
  sięga odczytu, Cmssy obniży ofertę, ale jej nie podniesie.
- Odczyt zwraca `CONFLICT`, gdy polecenie zmiany stanu jest przejęte albo ma nieznany wynik.

Przejęcie `UPDATE_STOCK` niesie:

```json
{ "stock": { "quantity": 0, "expectedQuantity": 7, "sourceVersion": "v41", "stockRevision": "...", "epoch": 3 },
  "namespace": "demo-offers", "externalOfferId": "offer-1" }
```

Zapisz `quantity` tylko wtedy, gdy oferta wciąż ma `sourceVersion`. Potem odczytaj ofertę i zgłoś
`observedStock` z ilością i wersją, które marketplace pokazuje teraz, z `observedAt` nie wcześniejszym
niż przejęcie. Jeśli wersja zmieniła się przed zapisem, pomiń zapis, zgłoś `REJECTED` i przekaż nowy odczyt.
Symulator po sprzedaży zmienia też wersje pozostałych ofert z tym samym SKU. Własny adapter
musi uwzględnić wspólny zapas przy sprawdzaniu, czy można zwiększyć liczbę sztuk.

**Zero jest ilością.** `0` to poprawny cel i poprawna obserwacja. Wstrzymana oferta ma cel 0. Wyślij
je jak każdą inną liczbę i zgłoś `"quantity": 0`. Nie traktuj go jak braku wartości i nie zgłaszaj
`END`: jeśli marketplace sam zamyka wyprzedaną ofertę, oferta i jej klucz pozostają w Cmssy otwarte
do polecenia `END`. Zero można wysłać także dla produktu, który nie jest już w sprzedaży, a ilość
można obniżyć także po odrzuconej edycji. Żaden z tych przypadków nie pozwala jej podnieść.

### 6. Zakończenie

Aby sprawdzić opóźnioną sprzedaż, najpierw wykonaj symulowany zakup z sekcji 8.

`END` zamyka klucz oferty z chwilą raportu. Sprzedaż sprzed tej chwili nadal znajdzie swoją ofertę,
także gdy zostanie zaimportowana później. Deklaracja `PUBLISH` bez `END` jest odrzucana, więc każdą
opublikowaną ofertę da się zamknąć. Ten sam klucz oferty można po zakończeniu opublikować ponownie.

### 7. Import ofert

Dla konta, które ma już oferty. To także jedyny sposób przejęcia katalogu po innym konektorze.

1. **Operator** `startImport(accountId, candidateId, expectedRevision)` i przekazuje zwrócony obiekt `{ id accountId candidateId }` jako JSON w `SESSION_JSON`. Użyj danych od zaufanego operatora. Klucz nie pozwala odczytać sesji w celu sprawdzenia konta.
   Kandydat ma `listings:import` i `listings:sync`. Sesja żyje 24 godziny.
2. **Konektor** wysyła przebieg 1.
3. **Operator** `reviewImport`: `ACCEPT`, `MAP` albo `SKIP` dla każdej oferty.
4. **Operator** `freezeImport(previousStopped: true)`: poprzedni system jest zatrzymany.
5. **Konektor** wysyła przebieg 2, identyczny z przebiegiem 1.
6. **Operator** `activateImport(confirm: true)`: kandydat staje się integracją ofert, a zaakceptowane
   oferty dostają swoje klucze.

```graphql
mutation ImportPage($sessionId: ID!, $pass: Int!, $page: Int!, $final: Boolean!, $checkpoint: String!, $offers: [ListingImportOfferInput!]!) {
  listing {
    submitImportPage(sessionId: $sessionId, pass: $pass, page: $page, final: $final, checkpoint: $checkpoint, kinds: ["SIMPLE"], offers: $offers) {
      sessionId pass nextPage complete
    }
  }
}
```

```json
{ "namespace": "demo-offers", "externalOfferId": "offer-1", "sku": "QA-MUG", "state": "ACTIVE", "fingerprint": "v41",
  "price": { "amountMinor": 1230, "currency": "PLN", "observedAt": "2026-12-28T10:00:00.000Z" } }
```

- Strony liczone od zera, najwyżej 200 ofert na stronę, 500 stron i 20 000 ofert. Pusta może być
  tylko strona końcowa. `state` to `ACTIVE` albo `PAUSED`.
- `checkpoint` i `kinds` są stałe przez cały przebieg. `fingerprint` zmienia się, gdy zmienia się
  oferta.
- Ta sama strona wysłana ponownie jest bezpieczna. Zmieniona strona to `CONFLICT`. W przebiegu 2
  każda różnica w ofertach, odciskach albo kwotach cen anuluje sesję: źródło się zmieniło, zacznij od
  nowa.

### 8. Sprzedaż i jej oferta

Podaj klucz oferty w każdej pozycji. W przykładzie zastąp ID i czas sprzedaży danymi z symulatora.
Na nowym koncie testowym wykonaj ten krok **przed zakończeniem oferty**. Ustaw stan na 5,
potwierdź cenę i udostępnij w zatwierdzonej treści atrybut `sku` z wartością `QA-MUG`.
Produkt w Cmssy musi mieć ten sam unikalny SKU. Uruchom skrypt raz w katalogu
`channel-connector`. Zastąp `offer-1` rzeczywistym ID z symulatora. Każde uruchomienie
tworzy nowy zakup wyłącznie w lokalnym symulatorze.

```sh
node --env-file-if-exists=.env --input-type=module <<'JS'
import { openJournal, openMarketplace, readConfig } from "./src/index.mjs";
const { scope } = readConfig(process.env);
const dir = ".state/" + scope.slice(0, 16);
const journal = openJournal({ dir, scope });
try {
  const market = openMarketplace({ dir, scope });
  const offer = await market.offer("offer-1");
  if (offer?.sku !== "QA-MUG") throw new Error("Check offer ID and SKU mapping");
  console.log(market.buy(offer.id, 2).id);
} finally {
  journal.close();
}
JS
```

Zachowaj wypisany identyfikator sprzedaży. Aby sprawdzić opóźniony import, zakończ ofertę
według sekcji 6 i dopiero wtedy uruchom `npm run sync -- sale SALE_ID` z tym identyfikatorem.
To polecenie **zapisuje zamówienie w testowym workspace**. Oczekuj `IMPORTED`, `MATCHED`
i 3 sztuk w Cmssy. Powtórz tylko import. Identyfikator zamówienia i stan powinny pozostać bez zmian.

W SDK sprawdź, czy `(await sales.check(document)).accountId` odpowiada
`CMSSY_ACCOUNT_ID`. Zarówno do `sales.import`, jak i `sales.result` przekaż `offerSource: true`,
żeby odczytać status powiązania. Przy `NEEDS_MAPPING` albo `blocked: true` operator musi
rozwiązać problem, zanim konektor potwierdzi rozliczenie sprzedaży.

Jako alternatywę dla importu przez CLI możesz wysłać poniższą mutację. Przykład dotyczy
dwóch sztuk po 12,30 PLN brutto z VAT 23%. Wyślij dokładne dane zakupu, w tym identyfikator
pozycji, nazwę, cenę i przeliczone sumy. Przy ponowieniu zachowaj cały dokument bez zmian.

```graphql
mutation ImportSale($document: SaleDocumentInput!) {
  salesImport {
    import(document: $document, stock: { mode: LOCAL }) {
      id status orderId blocked
      lines { lineId problem offerSource { status } }
    }
  }
}
```

```json
{
  "document": {
    "source": { "marketplace": "demo-market", "account": "seller-1" },
    "saleId": "sale-7",
    "soldAt": "2026-12-28T10:01:00.123Z",
    "soldAtPrecision": "MILLISECOND",
    "currency": "PLN",
    "pricesIncludeTax": true,
    "taxRounding": "PER_LINE",
    "lines": [
      { "id": "sale-7-1", "name": "QA Mug", "sku": "QA-MUG", "quantity": 2, "unitPrice": 1230,
        "discount": 0, "total": 2460, "tax": 460, "taxRate": 23,
        "offer": { "namespace": "demo-offers", "externalOfferId": "offer-1" } }
    ],
    "totals": { "subtotal": 2460, "discount": 0, "shipping": 0, "tax": 460, "total": 2460 }
  }
}
```

Cmssy sprawdza, która oferta miała ten klucz **w chwili `soldAt`**, a nie teraz, i zapisuje odpowiedź
razem ze sprzedażą. Później się ona nie zmienia.

| `offerSource.status` | Znaczenie |
| --- | --- |
| `MATCHED` | Klucz należał wtedy do jednej oferty |
| `MISSING_ID` | Linia nie ma `offer` |
| `UNCERTAIN_TIME` | `soldAtPrecision` pominięte albo `UNKNOWN`, albo `soldAt` jest w przyszłości |
| `UNBOUND` | Żadna oferta nie miała wtedy tego klucza |
| `AMBIGUOUS` | Klucz zmienił właściciela w obrębie podanej sekundy albo chwili |
| `CONFLICT` | Wskazówka `listingId` albo produkt znaleziony po SKU przeczy ofercie |
| `PENDING_MAPPING` | Dopasowano, ale linia nie ma jeszcze produktu |
| `LEGACY` | Zaimportowano, zanim istniała atrybucja |

`SECOND` wymaga, żeby klucz był zajęty przez całą sekundę UTC. Klucz widzi tylko `status`. Oferta,
powiązanie i kanał z chwili sprzedaży są dla operatora. Sprzedaż to jeden rekord na marketplace,
konto i `saleId`: po utraconej odpowiedzi zapytaj `salesImport.result` i wyślij ten sam dokument
ponownie tylko wtedy, gdy odpowie `null`.

### 9. Sygnały (opcjonalne)

Operator tworzy punkt końcowy przez `listing.createSignalEndpoint(integrationId, url)`. Sekret jest
pokazywany raz. Sygnał nazywa to, co się zmieniło, i nic więcej:

```json
{ "eventId": "listing.command:665f1c2ab7e4d90012ab34ce:1", "contractVersion": 1, "workspaceId": "...",
  "accountId": "...", "listingId": "...", "commandId": "...", "listingRevision": 4,
  "assignmentRevision": 1, "occurredAt": "2026-12-28T10:00:00.000Z" }
```

Polecenie odczytaj kluczem. Sygnał może się spóźnić, zdublować albo zginąć, więc skanuj także
`openCommands`.

## Adapter tylko z kontraktem 1

Dla adaptera, w którym ceną i ilością zarządza się poza Cmssy. Konektor referencyjny opisany wyżej
deklaruje kontrakty 2 i 3 i jego instrukcje pozostają bez zmian. CLI z przykładu zawsze ogłasza
kontrakty 2 i 3, więc wykonaj te kroki we własnym adapterze.

1. **Konektor** ogłasza kontrakt 1 z `PUBLISH` i `END`. `PUBLISH` wymaga `END` dla tego samego
   rodzaju. Pomiń `priceContractVersion`, `stockContractVersion`, `UPDATE_PRICE` i `UPDATE_STOCK`.
   `expectedRevision` to bieżące `declarationRevision`.

```json
{
  "input": {
    "accountId": "665f1c2ab7e4d90012ab34cd",
    "contractVersion": 1,
    "assignmentRevision": 1,
    "expectedRevision": 0,
    "operations": [
      { "operation": "PUBLISH", "kinds": ["SIMPLE"] },
      { "operation": "END", "kinds": ["SIMPLE"] }
    ]
  }
}
```

2. **Operator** odczytuje `priceState` i przekazuje aktualne `priceRevision` jako `revision`
   do mutacji poniżej. Potrzebuje sesji z uprawnieniami `integrations:view`, `models:view`,
   `models:edit` i `models:publish`. Sama publikacja wymaga dodatkowo `media:view`.
   Domyślna polityka stanu pozostaje `EXTERNAL`. Przy `publish` pomija `expectedPriceRevision`.
   Ta deklaracja nie obsługuje `updatePrice` ani `updateStock`.

```graphql
query ReadPrice($accountId: ID!, $listingId: ID!) {
  listing {
    priceState(accountId: $accountId, listingId: $listingId) { mode priceRevision conflict }
  }
}

mutation ExternalPrice($accountId: ID!, $listingId: ID!, $revision: String!, $resolve: Boolean) {
  listing {
    setPricePolicy(
      accountId: $accountId, listingId: $listingId,
      mode: "EXTERNAL", expectedPriceRevision: $revision, resolveConflict: $resolve
    ) { mode priceRevision conflict }
  }
}
```

   Pomiń zmienną `resolve`, gdy `conflict` ma wartość `false`. Przy `true` sprawdź cenę w kanale.
   Tylko jeśli akceptujesz tę cenę, przekaż `resolve: true` i bieżącą rewizję. Sam wybór
   `EXTERNAL` nie usuwa konfliktu. Przed publikacją potwierdź `conflict: false`.

3. **Konektor** przejmuje `PUBLISH` z `contractVersion` 1. Ładunek nie zawiera `price`. Zgłoś
   `SUCCEEDED` tylko z `namespace` i `externalOfferId`. Nie wysyłaj `observedPrice` ani
   `observedStock` i nie wywołuj `observeStock`.
4. `END` i import sprzedaży działają jak w sekcjach 6 i 8.
5. Kontrakt 1 obsługuje też `IMPORT` i `UPDATE_CONTENT` dla `SIMPLE`, obok `PUBLISH` i `END`.
   Dodaj je do deklaracji tylko wtedy, gdy adapter je wykonuje.

## Pułapki i odzyskiwanie

**Nigdy nie powtarzaj zapisu na domysł.** Przekroczony czas nie oznacza, że zapis się nie udał.

| Po utraconej odpowiedzi na | Zrób |
| --- | --- |
| Zapis na marketplace'ie | Odczytaj wynik po kluczu żądania. Nigdy nie twórz ani nie zmieniaj ponownie |
| `claimCommand` | Nic. Token dzierżawy przyszedł raz i przepadł. Zostaw polecenie operatorowi |
| `reportCommand` | Wyślij **ten sam** raport z tym samym tokenem dzierżawy. Jest przyjmowany także po dzierżawie. Raport różniący się czymkolwiek, także `observedAt`, to `IDEMPOTENCY_CONFLICT`, więc zapisz raport, zanim go wyślesz |
| `announceCapabilities`, `reportCategories`, `submitImportPage` | Wyślij te same dane ponownie |
| `observeStock` | Wyślij ten sam odczyt ponownie |
| `salesImport.import` | Najpierw zapytaj `salesImport.result` |

Po udanym PUBLISH przekaż w `offerCreatedAt` czas utworzenia zweryfikowanej oferty odczytany z marketplace’u. Pozwala to przypisać sprzedaż z czasu oczekiwania na potwierdzenie. Gdy brakuje wiarygodnej daty, pomiń pole. Cmssy powiąże ofertę od momentu potwierdzenia. Nie podstawiaj czasu przejęcia polecenia.

**Dzierżawa trwa 300 sekund i nie da się jej przedłużyć.** Przejęte polecenie, którego dzierżawa
wygasła, widać jako `UNKNOWN`, a jego ofertę jako `REVIEW`. Konektor nie może go już rozliczyć,
a pierwszy raport po terminie to `CONFLICT`. Jeśli wynik na marketplace'ie nie jest znany przed
terminem, zgłoś `outcome: "UNKNOWN"` i przestań.

**`UNKNOWN` należy do operatora.** Dla tej oferty nic więcej się nie ruszy, dopóki nie sprawdzi on
konta na marketplace'ie i nie rozstrzygnie polecenia:

```graphql
mutation Reconcile($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $attempt: Int!, $effectiveAt: String) {
  listing {
    reconcileCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, attempt: $attempt, decision: "APPLIED", evidenceRef: "ticket-1042", namespace: "demo-offers", externalOfferId: "offer-1", effectiveAt: $effectiveAt) {
      commandId status
    }
  }
}
```

`APPLIED` wymaga klucza oferty, rzeczywistego `effectiveAt` dla `PUBLISH` i `END`, `observedPrice`
w kontrakcie 2 i `observedStock` w kontrakcie 3. `NOT_APPLIED` jest tylko dla zapisu, który nie mógł
się wydarzyć. Decyzja jest ostateczna. Rolą konektora jest zachować to, co wie: klucz żądania, czas
i ostatni odczyt. `listing.unsettledCommands` zwraca takie polecenia, także z poprzedniego
przypisania.

**Na co jeszcze uważać:**

- **Przejęcie może zakończyć polecenie.** Przy przejęciu Cmssy ponownie sprawdza zatwierdzenie. Jeśli
  cena, stan, treść albo schemat się zmieniły, polecenie jest odrzucane, a przejęcie zwraca ten błąd.
  Po każdym błędzie przejęcia odczytaj `listing.command` i działaj tylko na `PENDING`.
- **Odczyt przesuwa rewizję stanu.** Odczyt przekazany między `updateStock` operatora a przejęciem
  sprawia, że to przejęcie się nie uda. Czytaj przed zatwierdzeniem, nie po.
- **Czekaj na `retryAfter`.** Po `RATE_LIMITED` oferta do tego czasu nie przyjmuje nowego polecenia.
- **Zmiana przypisania.** Polecenia poprzedniego przypisania odpowiadają `FORBIDDEN`. Porzuć je i nie
  zgłaszaj ich po czasie.
- **Zakres na połączeniu nie wystarczy.** Klucz też go potrzebuje. Nowy klucz zaczyna bez niego.
- **Jeden proces na konto.** Dwa procesy zapisujące rozdzielają dziennik, dzięki któremu powtórka
  jest bezpieczna.
- **Import przed przypisaniem.** Nowy kandydat przejmujący istniejący katalog wysyła oba przebiegi
  z `listings:import`, zanim dostanie przypisanie ofert i zanim ogłosi możliwości.
- **Najpierw zatrzymaj stare połączenie.** Poprzedni system wyłącz poza Cmssy, przed `freezeImport`.
  `previousStopped: true` tylko potwierdza, że to zrobiono.
- **Po przejęciu odśwież przypisanie.** Wczytaj ponownie ustawienia konta, żeby pobrać nowe
  `listingAssignmentRevision`. Przed publikacją operator ponownie zatwierdza treść w nowym
  przypisaniu, razem z jawnym atrybutem `sku`.
- **Końcową stronę importu można powtórzyć.** Jeśli połączenie zerwało się po przyjęciu strony przez
  serwer, wyślij identyczną stronę, dopóki sesja jest otwarta. Przez cały drugi przebieg, także
  przy ponowieniach, używaj tego samego klucza. Po zmianie klucza w trakcie weryfikacji rozpocznij
  import od nowa.
- **`MULTI_ENUM` nie ma `maxSelections` w v1.** Limit kanału pokaż w `label` pola i egzekwuj
  go w konektorze albo w kanale, zanim zastosujesz zmianę.
- **W ID ofert wielkość liter ma znaczenie.** `T1` i `t1` to dwie oferty. Nie zmieniaj wielkości
  liter przy zapisie, porównywaniu ani wysyłce.
- **Podaj ID każdej pozycji.** Pole `offerSource` wskazuje źródło sprzedaży. Jeśli znasz SKU,
  prześlij je. W przeciwnym razie pomiń pole i obsłuż `NEEDS_MAPPING`. Użyj potwierdzonej stawki
  i podanej lub wiarygodnie obliczonej kwoty podatku. Wstrzymaj import, jeśli nie możesz ustalić obu.
- **Rozdziel stan oferty i rozliczenie sprzedaży.** Przy zasadach `EXTERNAL` ceną i ilością
  oferty zarządza marketplace, a Cmssy nie wysyła poleceń ceny ani stanu. `stock: { mode: LOCAL }`
  przy imporcie sprzedaży działa osobno. Cmssy zmniejsza śledzony stan, gdy wystarczy go na całe
  zamówienie. Przy niedoborze blokuje zamówienie bez częściowego rozchodu. W obu przypadkach
  stan w kanale pozostaje bez zmian.
- **Sprawdź wynik zapisu.** Odzyskaj wynik po trwałym kluczu
  żądania i odczycie, potem zgłoś to, co pokazuje marketplace. Bez dowodu zgłoś `UNKNOWN`. Żadnych
  ponowień na ślepo.

| Kod | Co zrobić |
| --- | --- |
| Brak odpowiedzi, przekroczony czas, 5xx | Tabela powyżej |
| `FORBIDDEN` | Przestań. Powtarzanie nie pomoże, operator sprawdza przypisanie i zakresy |
| `STALE_ASSIGNMENT` | Odczytaj `effectiveCapabilities` i zacznij od nowa z nową rewizją |
| `STALE_REVISION` | Odczytaj bieżący stan i zdecyduj ponownie |
| `CONFLICT`, `IDEMPOTENCY_CONFLICT` | Nie powtarzaj. Stan albo dane różnią się od zapisanych |
| `UNSUPPORTED_VERSION`, `UNSUPPORTED_CAPABILITY` | Ogłoś to, co konektor obsługuje |
| `UNAVAILABLE` | Brakuje warunku wstępnego. Zobacz [Diagnostyka](#diagnostyka) |
| `INVALID_INPUT`, `BAD_USER_INPUT`, `NOT_FOUND` | Popraw dane |

Błędy przychodzą jako `errors[0].extensions.code`, najczęściej z HTTP 200. Kluczy, tokenów dzierżawy
i danych klientów nie zapisuj w logach ani raportach.
