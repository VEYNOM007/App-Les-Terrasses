# Mesure interne du tunnel

La mesure du lot 5 est désactivée par défaut. L’attribution existante continue de fonctionner avec `?src=`, les cinq liens courts et le cookie `lt_src`. Ce cookie conserve la première source pendant 90 jours et la transmet au questionnaire. Les neuf codes reconnus sont `instagram-bio`, `instagram-story`, `carrousel-instagram`, `facebook-groupe`, `whatsapp`, `tiktok`, `youtube`, `ambassade` et `pub-instagram`.

## Règles de comptage

| Étape | Déclenchement |
| --- | --- |
| Visite | Première page publique suivie dans un onglet pendant une fenêtre fixe de 30 minutes. Une arrivée directe sur le questionnaire compte aussi comme visite. |
| Ouverture | Affichage de `/avis`. |
| Début | Clic sur « Commencer ». |
| Soumission | Première réponse enregistrée pour cette visite. |
| Contact | Coordonnées enregistrées avec consentement lors de la première soumission de cette visite. |

Le navigateur conserve un identifiant aléatoire pendant la fenêtre dans `sessionStorage`. PostgreSQL déduplique chaque étape par identifiant, y compris si plusieurs requêtes concurrentes arrivent. Les étapes ultérieures complètent les précédentes si une requête précoce a échoué. Les actualisations et les retours arrière dans la fenêtre ne créent pas de nouveau comptage. Un formulaire déjà commencé garde son identifiant jusqu’à la fin du parcours courant. La clé de soumission aléatoire est distincte de l’identifiant de mesure et sert à retourner la réponse déjà enregistrée si une tentative est rejouée. La base analytique ne contient aucun lien vers l’identifiant de réponse.

Les agrégats utilisent la **date UTC de la visite**, y compris lorsque la conversion arrive le lendemain. La première attribution connue est conservée. Une visite d’abord sans source peut être attribuée au premier code reçu avant soumission. Les codes hors référentiel deviennent `other` dans les statistiques. L’absence de source est représentée par `null`.

## Lecture des statistiques

`GET /v1/admin/surveys/funnel?from=2026-12-01&to=2026-12-01` est réservé aux administrateurs et renvoie des lignes agrégées par date et source. La période est inclusive, limitée à 366 jours et couvre par défaut 30 jours jusqu’à la date de fin. Les lignes sans visite sont omises. Les taux sont des fractions de 0 à 1.

- Conversion = soumissions / visites.
- Abandon = (débuts − soumissions) / débuts, ou `null` si aucun début.

Exemple fictif, le 1er décembre UTC pour Instagram bio.

| Visites | Ouvertures | Débuts | Soumissions | Contacts | Conversion | Abandon |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 60 | 40 | 20 | 8 | 20 % | 50 % |

## Limites et activation

Les visites mesurent des parcours d’onglet, pas des personnes uniques. Plusieurs onglets ou appareils, une nouvelle fenêtre, un navigateur qui bloque le stockage ou une requête bloquée peuvent changer les effectifs. Les taux d’abandon des cohortes récentes restent provisoires. Les codes décrivent l’attribution de campagne déclarée par l’URL, sans preuve de provenance. Le lot 5 ne remplit pas rétroactivement les statistiques.

Les événements ne contiennent ni adresse IP, ni empreinte du navigateur, ni coordonnées, ni réponse au questionnaire. Ils sont traités par l’API du projet et ne sont envoyés à aucun prestataire analytique. Les journaux d’accès techniques habituels relèvent d’un traitement distinct.

L’activation exige `NEXT_PUBLIC_SURVEY_FUNNEL_ENABLED=true` à la construction du Web et `SURVEY_FUNNEL_ENABLED=true` dans l’API. Les valeurs par défaut sont `false`. Avant activation publique, faire confirmer les conditions légales du stockage dans le navigateur, la durée de conservation des événements et la notice d’information. Si un consentement spécifique est nécessaire, recueillir ce consentement avant tout stockage ou envoi analytique. L’accord au contact ne couvre pas la mesure d’audience. [Cadre juridique de l’IPDCP](https://ipdcp.tg/ipdcp/cadre-juridique/) · [Repères CNIL sur la mesure d’audience](https://www.cnil.fr/fr/node/677)
