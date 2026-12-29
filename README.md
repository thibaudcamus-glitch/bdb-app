# Application BDB (version bêta)

Application interne de BDB Travaux Publics, réservée aux bêta-testeurs.

- La connexion se fait avec un identifiant et un mot de passe personnels, vérifiés par le serveur.
- Le code de l'application (`code/*.enc`) est chiffré : la clé n'est remise qu'aux personnes connectées et autorisées.
- Les données sont stockées sur le serveur et ne sont lisibles qu'après connexion.
