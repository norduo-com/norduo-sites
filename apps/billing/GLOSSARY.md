# Billing

Norduo's subscription and payment terms: what a client pays for its site, and what happens when it doesn't. The [billing PRD](https://github.com/norduo-com/norduo-sites/issues/194) says how it all behaves. **Subscription** and **Site lock** are defined in [Vefstjórn's glossary](../../packages/cms/GLOSSARY.md).

## Language

Amounts are in DKK, and code holds them as integers in øre (`_ore`, `Ore`), so `5_000_000` is 50.000 DKK.

### People

**Client** (UI: _Viðskiptavinur_):
Who Norduo bills. A client has one subscription, for one site, and its own Vefstjórn users. The client is who pays; the site (UI: _Vefur_) is what is paid for.
_Avoid_: Customer, account, tenant, "site" for who pays

**Super admin** (UI: _Stjórnborð_):
Norduo's own app for running every client, open only to Norduo. It is a place, not a user role.
_Avoid_: Admin panel, dashboard, Vefstjórn

**Administrator** (UI: _Stjórnandi_; code: `admin`):
A client's Vefstjórn user who edits content and also sees and manages the subscription. A client always keeps at least one.
_Avoid_: Owner, super admin, "admin" on its own in prose

**Editor** (UI: _Ritstjóri_):
A client's Vefstjórn user who edits content and never sees the subscription.
_Avoid_: Member, author

### Days

**Day**:
A calendar day in Copenhagen, written `YYYY-MM-DD`: the day a charge is due, a payment made or an invoice issued. A timestamp (stored in UTC) is turned into its day with `inCopenhagen`, never by cutting it, which gives yesterday for the first hour or two after midnight.
_Avoid_: UTC date, the client's local date

### Paying

**Payment frequency** (UI: _Greiðsluleið_; code: `planMonths`):
How often a client pays: every month, six months or twelve months. The longer two carry a **frequency discount**. A change applies from the next payment, with nothing prorated. Despite its Icelandic label, it says nothing about which card pays.
_Avoid_: Plan, billing cycle, tier, payment method

**Charge** (UI: _Greiðsla_):
The amount due for one period of a subscription, taken from a saved card. Discounts come off first, then credits, and it is never below zero. When nothing is left to pay, no card is charged.
_Avoid_: Transaction, order (the payment provider's record of a charge)

**Try** (UI: _Tilraun_):
One attempt to collect a charge, on the primary card and then the backup cards. The first is on the day the charge is due; after a failure two more follow, three and seven days later. Nothing is tried automatically after the third. The client can charge again at any time while the site is open ("Reyna greiðslu aftur"); that is not one of the three.
_Avoid_: Attempt, retry for the first one

**Dunning** (UI: _Hvað gerist næst_):
What follows a first failed try: the remaining tries, a final warning two days before the lock, and the lock one month after the first failure.
_Avoid_: Collection (a Vefstjórn term)

**Primary card** (UI: _Aðalkort_):
The saved card a charge is tried on first.
_Avoid_: Main card, default card, payment method

**Backup card** (UI: _Önnur kort_ in Áskrift, _Varakort_ in the super admin):
Any other saved card, tried in turn when the primary card is declined.
_Avoid_: Secondary card

**Consent** (UI: _Heimild til skuldfærslu_):
A recorded permission for Norduo to charge a card automatically: who gave it, when, for which card and under which terms version. One is given with each card saved, and it is never changed or deleted.
_Avoid_: Agreement, authorisation, mandate

**Terms version** (UI: _Útgáfa_ of the _Skilmálar_):
One numbered edition of Norduo's subscription terms. A consent records the version it was given under, and old versions stay readable.
_Avoid_: Revision

### Invoices and money off

**Invoice** (UI: _Reikningur_):
The numbered document for a paid period, issued only once its charge succeeds or nothing is left to pay. All clients share one number series with no gaps, and an invoice never changes. The **receipt** (UI: _Kvittun_) is the email that carries it.
_Avoid_: Receipt (for the document), bill

**Credit note** (UI: _Kreditreikningur_):
A document that reverses an invoice, naming it and taking the next number in the same series.
_Avoid_: Credit (something else), negative invoice

**Discount** (UI: _Afsláttur_):
A percentage or fixed amount that Norduo takes off a client's charges, for a set number of payments or with no end, under a text the invoice shows. It is separate from the frequency discount.
_Avoid_: Coupon, credit

**Credit** (UI: _Inneign_):
An amount Norduo gives a client to be used up by coming charges, for instance after a fault. What one charge doesn't use carries over to the next. No money moves.
_Avoid_: Refund, discount, credit note

**Refund** (UI: _Endurgreiðsla_):
Money sent back to a client's card for a charge already paid. It always comes with a credit note.
_Avoid_: Credit, reversal, chargeback

### Where a subscription stands

**Subscription status**:
A client's one tag: the first of these that applies. **Locked** (UI: _Lokaður_), **Ended** (_Áskrift lokið_), **Unpaid** (_Ógreitt_), **Cancelled** (_Segir upp_), **Failed** (_Mistókst n/3_), **Processing** (_Í vinnslu_), **No card** (_Vantar kort_), **Paused** (_Pásuð_) or **Active** (_Virk_).
_Avoid_: State in user-facing wording

**Locked** (UI: _Lokaður_):
A subscription whose site is closed by the site lock, as when a charge is still unpaid a month after it first failed. Norduo can open the site without payment; the amount is still owed.
_Avoid_: Suspended, ended

**Cancelled** (UI: _Segir upp_; the act is _Uppsögn_):
The client has cancelled but the paid period is still running. The site stays up, no new period is charged, and the cancellation can be undone until the end date.
_Avoid_: Ended, terminated

**Ended** (UI: _Áskrift lokið_):
A cancelled subscription past its end date. The site is closed and its content is kept for two years; nothing deletes it automatically.
_Avoid_: Cancelled, expired, deleted

**Paused** (UI: _Pásuð_):
Norduo has stopped charging for a while. Nothing is charged or owed for the paused time, and the next charge falls when the subscription resumes.
_Avoid_: Suspended, frozen, locked

### Norduo's side

**Needs attention** (UI: _Þarfnast athygli_):
The super admin's list of clients with something to act on: a failing payment, no card, a primary card expiring within 30 days, or a locked site. It is not a subscription status.
_Avoid_: Alerts, issues

**Log** (UI: _Saga_):
What has been done for one client, by whom and when, newest first. Entries are never changed or deleted.
_Avoid_: History (Áskrift's _Greiðslusaga_ lists invoices and failed payments), audit trail

**Yearly limit** (UI: _mörk_, on _Velta_):
The most Norduo's turnover (_Velta_) may reach in a year. Invoiced subscriptions and other income both count against it. It is a constant in øre: `YEARLY_LIMIT_ORE` in `apps/billing/src/admin/data.ts`, `5_000_000` = 50.000 DKK.
_Avoid_: Quota, cap, budget

**Other income** (UI: _Aðrir reikningar_):
A bill Norduo sends outside the system for work that is not a subscription, entered by hand so that it counts against the yearly limit. It takes no invoice number and charges no card.
_Avoid_: Manual invoice, external invoice
