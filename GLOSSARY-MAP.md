# Glossary Map

## Contexts

- [Vefstjórn](./packages/cms/GLOSSARY.md): the shared CMS; generic content terms that every site's config is built from
- [Berghald](./sites/berghald/GLOSSARY.md): Berghald's business terms (projects, services, seasons)
- [Billing](./apps/billing/GLOSSARY.md): Norduo's subscription and payment terms (charge, invoice, credit, subscription status)

## Relationships

- **Berghald → Vefstjórn**: Berghald's terms are expressed as Vefstjórn collections, singletons and fields in `sites/berghald/cms.config.ts`. Vefstjórn never names a Berghald term.
- **Billing → Vefstjórn**: billing decides what a client owes and who its administrators are; Vefstjórn shows the answer as the site's subscription. A client's site is closed with Vefstjórn's site lock.
