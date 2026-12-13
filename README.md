# Secret Santa de la famille

Site statique (GitHub Pages) + base Supabase.

1. L'organisateur clique sur « Connexion », crée son mot de passe (première fois), inscrit les prénoms et lance le tirage.
2. Chaque invité va sur le site, entre son prénom et ouvre son enveloppe.
3. L'organisateur voit qui a ouvert son enveloppe, jamais qui offre à qui.

## Sécurité

- Le tirage est fait et gardé côté serveur (`supabase.sql`). Un navigateur ne reçoit que le nom tiré par la personne qui ouvre son enveloppe.
- Les tables sont fermées (RLS sans règle). Le site ne passe que par des fonctions.
- Le mot de passe administrateur est haché (bcrypt). 5 essais ratés bloquent la connexion 15 minutes.
- Une enveloppe ouverte est liée à l'appareil qui l'a ouverte. Seul l'administrateur peut la débloquer.
- La clé dans `config.js` est la clé publique de Supabase : elle est faite pour être visible.

## Installation

1. Créer un projet Supabase, coller `supabase.sql` dans SQL Editor, lancer.
2. Renseigner l'adresse du projet et la clé publique dans `config.js`.

Mot de passe oublié : dans Supabase, table `santa_config`, vider la colonne `pass_hash`. Le site propose alors d'en créer un nouveau.

Budget par cadeau : 10 à 15 €. Pour le changer, modifier `BUDGET` dans `app.js`.
