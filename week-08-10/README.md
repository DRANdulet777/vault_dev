# Simple Vault — практика Anchor

Минимальный SPL-токен vault на Anchor 0.31.1.  
Три инструкции: `initialize_vault` → `deposit` → `withdraw`.

---

## Что делает контракт

```
initialize_vault   создаёт VaultState PDA, vault token account, share mint
deposit(amount)    переводит токены в vault → минтит shares пользователю
withdraw(shares)   сжигает shares → возвращает токены пользователю
```

**Формула shares:**
```
Первый депозит:       shares = amount          (1:1)
Последующие:          shares = amount × total_shares / total_tokens
Вывод:                tokens = shares × total_tokens / total_shares
```

---

## Предварительные требования

| Инструмент | Версия | Установка |
|---|---|---|
| Rust | stable | https://rustup.rs |
| Solana CLI | 1.18+ | https://docs.solana.com/cli/install-solana-cli-tools |
| Anchor CLI | 0.31.1 | `cargo install --git https://github.com/coral-xyz/anchor avm --locked && avm install 0.31.1 && avm use 0.31.1` |
| Node.js | 18+ | https://nodejs.org |
| Yarn | any | `npm i -g yarn` |

---

## Быстрый старт

### 1. Установить зависимости

```bash
cd week-08-10
yarn install
```

### 2. Сбилдить контракт

```bash
anchor build
```

Артефакты появятся в `target/deploy/`:
- `simple_vault.so` — скомпилированная программа
- `simple_vault-keypair.json` — keypair программы

### 3. Получить Program ID

```bash
anchor keys list
# simple_vault: EbojNUfh9Jk6dyZaaQAJWofbdnkvdxfQbeAPq6iWoHAu
```

Если создаёшь **с нуля** (новый keypair):
```bash
# после первого anchor build:
anchor keys sync    # обновит declare_id! в lib.rs и Anchor.toml автоматически
anchor build        # пересобрать с новым ID
```

### 4. Получить devnet SOL

```bash
solana config set --url devnet
solana address                  # покажет твой адрес
solana airdrop 2                # или через https://faucet.solana.com
solana balance
```

> Для деплоя нужно **~2.5 SOL** на devnet.

### 5. Задеплоить на devnet

```bash
anchor deploy --provider.cluster devnet
```

Успешный вывод:
```
Program Id: EbojNUfh9Jk6dyZaaQAJWofbdnkvdxfQbeAPq6iWoHAu
Deploy success
```

### 6. Запустить тесты

```bash
anchor test --provider.cluster devnet --skip-local-validator
```

---

## Структура проекта

```
vault-simple/
├── Anchor.toml                  # конфиг: cluster=devnet, program ID
├── Cargo.toml                   # workspace
├── package.json
├── tsconfig.json
├── programs/
│   └── simple_vault/
│       ├── Cargo.toml
│       └── src/
│           └── lib.rs           # весь контракт (инструкции + аккаунты + ошибки)
└── tests/
    └── vault.ts                 # TypeScript тесты (три пользователя)
```

---

## Тест-сценарий

Тесты (`tests/vault.ts`) покрывают:

1. **initialize_vault** — vault создан, `total_tokens=0`, `total_shares=0`
2. **initialize_user_position** — три пользователя получают отдельные PDA карточки.
3. **UserA deposit 100 / UserB deposit 50** — проверяются shares, агрегированный учёт и накопительная сумма депозитов в каждой карточке.
4. **UserA withdraw 50 shares** — проверяется возврат токенов; `deposited_amount` остаётся исторической суммой внесённых средств.
5. **UserC deposit 25; all users withdraw** — все shares сожжены, баланс vault равен нулю, карточки сохраняют историю взносов.

`deposit` требует `UserPosition` PDA именно для пары vault/user и увеличивает `deposited_amount` с проверкой переполнения. Это накопительная сумма внесений, а не текущая оценка позиции; снятие средств не уменьшает её. Ошибки обновления откатывают всю атомарную транзакцию, включая токеновые CPI.

---

## PDAs (Seeds)

| PDA | Seeds |
|---|---|
| `vault_state` | `["vault", token_mint]` |
| `vault_token_account` | `["vault_tokens", token_mint]` |
| `share_mint` | `["share_mint", token_mint]` |

---

## Возможные ошибки

| Ошибка | Причина |
|---|---|
| `insufficient funds` при деплое | Нужно больше SOL → `solana airdrop` или https://faucet.solana.com |
| `AccountNotInitialized` в тестах | Забыл задеплоить или указан неверный cluster |
| `ZeroAmount` | Передан `amount = 0` |
| `SharesTooSmall` | Депозит слишком мал относительно TVL vault |

---

## Дополнительные изменения для Weeks 8–10

- Реализован персональный накопительный учёт депозитов с overflow-проверкой и привязкой PDA к vault и signer.
- Тестовый сценарий расширен до трёх пользователей и полного выхода с проверкой нулевого остатка vault.
- Комиссия, пауза и минимальный депозит оставлены как факультативные упражнения из исходного README; точный статус требований сверяется с методичкой.

### Devnet verification (2026-11-30)

The updated program was built and upgraded at the existing Devnet program ID `37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5`; the upgrade transaction is [QqG8MKH2Cc6Jo5wHqkhqbjmqN4uBcxaXbPXCb3NBZacekNVrcnZhFsWWPtRBdNn9TWM1BPt1Tx5TeGD5Skezs8J](https://explorer.solana.com/tx/QqG8MKH2Cc6Jo5wHqkhqbjmqN4uBcxaXbPXCb3NBZacekNVrcnZhFsWWPtRBdNn9TWM1BPt1Tx5TeGD5Skezs8J?cluster=devnet). The Devnet integration suite then passed all 7 tests. Representative test transactions: [vault initialization](https://explorer.solana.com/tx/5JmZYTx2TY9wqYcQPY6mTaC9WWnWYVDjyFjkwET4rdxTMKHTRx6Qqy1MoeFb8qneEsQNJk4PpH5Gnm7MYtsoVJSu?cluster=devnet), [User A deposit](https://explorer.solana.com/tx/3Hi6neerWr5F4L4pHzcTnbpSMcDXPFLMrajfkupHqv6DQXBLwhGqfBo3S2eUxEXdLPCbkByppQDvzAcHaZCNBXGk?cluster=devnet), [User B deposit](https://explorer.solana.com/tx/55Qq2NAHgYpKe3kQuZZ1zDBuymB8Kxx1tVeC6CPT6nT3KC45VUzaRpH1eXaKNTBcohAtPt8PJaMsfFREn3gRh1z2?cluster=devnet), and [User A partial withdrawal](https://explorer.solana.com/tx/65rjNQoENfPyfeBT9isz5CxMhQ8g6Me9DCTJXLYsBAwyMFbu5ea3ukz7h83hWRd2PRygEef73697nPPwn4ksY2yM?cluster=devnet).

---

## Week 8 — User Position PDA (карточка пользователя)

Добавлена инструкция `initialize_user_position`, создающая отдельную on-chain карточку пользователя для конкретного vault.

### Схема аккаунтов

```text
Admin / User (signer, payer)
        |
        v
VaultState PDA  <--- token mint
        |
        +-- Vault token account PDA (authority: VaultState)
        +-- Share mint PDA (authority: VaultState)
        |
        +-- UserPosition PDA (уникальная карточка пользователя)
```

| Account | Seeds | Назначение |
|---|---|---|
| `VaultState` | `vault`, `token_mint` | Администратор, mint токена, адреса хранилища и share mint, агрегированный учёт |
| `vault_token_account` | `vault_tokens`, `token_mint` | Токен-хранилище под контролем Vault PDA |
| `share_mint` | `share_mint`, `token_mint` | Mint share-токенов, authority — Vault PDA |
| `UserPosition` | `user_position`, `vault_state`, `user` | Карточка пользователя, связанная с vault и владельцем |

`UserPosition` хранит:
- `vault` — адрес vault;
- `user` — адрес пользователя;
- `deposited_amount` — историческая совокупная сумма успешных депозитов; инициализируется нулём и обновляется при каждом `deposit`;
- `bump` — bump PDA.

### Создание карточки

После `initialize_vault` пользователь вызывает `initialize_user_position`. Карточка создаётся один раз, оплачивается самим пользователем и детерминированно адресуется через PDA seeds. Повторное создание по тому же адресу не проходит, поскольку аккаунт уже существует.

### Проверка

В тесте проверяется создание карточек трёх пользователей, соответствие полей `vault` и `user`, начальное значение `deposited_amount = 0`, уникальность адресов, учёт депозитов и полное закрытие vault после вывода всех shares.

### PDA seeds

| PDA | Seeds |
|---|---|
| Vault | `['vault', token_mint]` |
| Vault token account | `['vault_tokens', token_mint]` |
| Share mint | `['share_mint', token_mint]` |
| User position | `['user_position', vault_state, user]` |

> Тесты и сборку необходимо выполнить локально с установленным Anchor CLI 0.31.1, Solana CLI и Node/Yarn. Devnet-деплой и ссылки Explorer добавляются после успешного запуска.

## Weeks 12–14 — Raydium CLMM and Liquidity Vault capstone

The vault now has a second token account and admin-only Raydium CLMM CPI instructions for swaps, position opening, fee collection, and close/rebalance. Swap and close apply minimum-output protection. Deposits and withdrawals are rejected on chain while a position is active, keeping share accounting tied to liquid VTB. The Week 14 client supports Phantom/Solflare on Devnet, displays token/share balances and vault assets, and exposes user and admin actions with transaction status and Explorer links.

See [the Week 14 README](../week-14/README.md) for launch steps, account architecture, Devnet addresses, verified transaction links, the selected range and returned amounts, and the team contribution checklist. Run `yarn verify:week12-14` in this directory to inspect live Devnet balances, active position details, and transaction statuses.

The final program upgrade is [TjbMMoK4Yw8kbHxPDBCax2wBNKqLkJDRXHfwxMTUpE4VcPKC8ffy8RFBguTKTaYTBQJ3pFjRkYPu2deUViuyCwf](https://explorer.solana.com/tx/TjbMMoK4Yw8kbHxPDBCax2wBNKqLkJDRXHfwxMTUpE4VcPKC8ffy8RFBguTKTaYTBQJ3pFjRkYPu2deUViuyCwf?cluster=devnet). The Anchor Devnet suite passed all seven tests after that upgrade. The browser wallet flow is implemented but was not signed through a browser session in this shell.
