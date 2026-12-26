# Vefstjórn

The shared CMS. A site describes its content in a config, and Vefstjórn builds its editing screens from it without knowing anything about the site.

## Language

**Collection**:
A kind of content an editor can create many of, shown as a list (e.g. a site's projects or team members).
_Avoid_: Content type, model, table

**Singleton**:
A kind of content that exists exactly once per site, such as its settings.
_Avoid_: Global, single

**Page** (UI: _Síða_, listed under _Síður og textar_):
One of a site's fixed set of public pages. It has a header, SEO fields and an ordered list of blocks. Editors fill and arrange pages but cannot create or delete them.
_Avoid_: Route, screen

**Block** (UI: _Hluti_, listed under _Efni síðunnar_):
A section of a page that an editor can add, remove or move, chosen from the block types that page allows. The site decides how each block type looks.
_Avoid_: Component, widget, module

**Config hook**:
A pure function or flag in a site's config that adds to a generic screen: a list's notice and badges, a collection's warnings, a note card. It returns label keys, never wording, and never blocks a save.
_Avoid_: Plugin, slot, extension

**Draft** (UI: _Drög_):
A document in a collection that is saved but not shown on the public site. Only collections have drafts; a singleton goes live when saved.
_Avoid_: Unpublished, hidden

**Published** (UI: _Birt_):
A document in a collection that the public site shows.
_Avoid_: Live, active

**Media library** (UI: _Myndasafn_):
Every image and video uploaded to a site, in one place, with where each is used. An image filling a single image field can't be deleted until it's replaced there; one in a gallery is removed from it.
_Avoid_: Assets, uploads, gallery

**Master image**:
The one stored copy of an uploaded image: shrunk, cleaned of location and camera data, and the source of every size the site shows. The photo as it came off the phone is not kept.
_Avoid_: Original, source file

**Overview** (UI: _Yfirlit_):
Vefstjórn's start screen: recently edited documents, published and draft counts, and the site's shortcuts.
_Avoid_: Dashboard, home

**Subscription** (UI: _Áskrift_):
What a site pays Norduo for, with its payment history and invoices. Every site has one. [Billing's glossary](../../apps/billing/GLOSSARY.md) defines its terms.
_Avoid_: Account, plan (say payment frequency), billing (that is Norduo's system behind it)

**Administrator** and **Editor** (UI: _Stjórnandi_, _Ritstjóri_):
The two kinds of Vefstjórn user, as billing records them. Both edit content; only an administrator sees the subscription.
_Avoid_: Owner, member, role names in other words

**Site lock** (UI: _Vefnum hefur verið lokað_):
Norduo's switch that closes a site's public pages until it is turned off. Visitors see that the site is temporarily closed; editors keep using Vefstjórn.
_Avoid_: Maintenance mode, suspension, offline

**Preview** (UI: _Forskoðun_, button _Forskoða_):
A draft shown on its real public page, only to whoever holds a short-lived preview link for that one document. Everything else on the page shows published content. Only drafts can be previewed.
_Avoid_: Staging, test page

**Enquiry** (UI: _Fyrirspurn_):
A message a visitor sends through a site's quote form: their contact details, answers and any photos. It is kept for a fixed time, longer if it becomes a job. It is _unverified_ (email: _Óstaðfest_) when the bot check was unavailable and it was accepted without one.
_Avoid_: Lead, message, submission, ticket

**Job** (UI: _Verk_, link _Merkja sem verk_):
An enquiry the site owner has marked as having led to work. Marking it lengthens how long it is kept.
_Avoid_: Order, conversion, won

**Machine translation** (UI: _Vélþýðing_):
An English text the CMS wrote from the Icelandic after a save. It is shown on the public site as it is; nobody approves it. An editor may type over it, and the hand-written text stays until its Icelandic changes. One not yet written is waiting (_Bíður þýðingar_) or failed (_Þýðing tókst ekki_).
_Avoid_: Auto-translate, draft translation, unreviewed, approved
