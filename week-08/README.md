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
cd vault-simple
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
    └── vault.ts                 # TypeScript тесты (два пользователя)
```

---

## Тест-сценарий

Тесты (`tests/vault.ts`) покрывают:

1. **initialize_vault** — vault создан, `total_tokens=0`, `total_shares=0`
2. **UserA deposit 100** — получает 100 shares (1:1, первый депозит)
3. **UserB deposit 50** — получает 50 shares, соотношение A/B = 66.7%/33.3%
4. **UserA withdraw 50 shares** — получает 50 токенов обратно
5. **Итог** — UserA и UserB по 50 shares (50%/50%), on-chain баланс совпадает с vault state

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

## Задание для практики

Реализовать самостоятельно или изменить:

- [ ] Добавить **комиссию 1%** при депозите (переводить на `fee_wallet`)
- [ ] Добавить **паузу** (`is_paused: bool`) — admin может остановить депозиты
- [ ] Добавить **минимальный депозит** (например, ≥ 1 токен)
- [ ] Написать тест: **три пользователя** делают deposit → все выводят → vault пуст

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
- `deposited_amount` — учёт внесённой суммы (на этапе недели 8 инициализируется нулём; логика обновления появится на этапе депозитов);
- `bump` — bump PDA.

### Создание карточки

После `initialize_vault` пользователь вызывает `initialize_user_position`. Карточка создаётся один раз, оплачивается самим пользователем и детерминированно адресуется через PDA seeds. Повторное создание по тому же адресу не проходит, поскольку аккаунт уже существует.

### Проверка

В тесте проверяется создание карточек двух пользователей, соответствие полей `vault` и `user`, начальное значение `deposited_amount = 0` и уникальность адресов карточек.

### PDA seeds

| PDA | Seeds |
|---|---|
| Vault | `['vault', token_mint]` |
| Vault token account | `['vault_tokens', token_mint]` |
| Share mint | `['share_mint', token_mint]` |
| User position | `['user_position', vault_state, user]` |

> Тесты и сборку необходимо выполнить локально с установленным Anchor CLI 0.31.1, Solana CLI и Node/Yarn. Devnet-деплой и ссылки Explorer добавляются после успешного запуска.
