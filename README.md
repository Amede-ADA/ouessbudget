# OuessBudget

Budget mensuel : prévision, dépenses réelles, bilan et réserves. L'application fonctionne dans le navigateur et s'installe sur le téléphone.

**Ce dépôt contient uniquement le code.** Le budget est chiffré sur l'appareil, puis enregistré dans un second dépôt, privé. Ne déposez jamais de sauvegarde, d'export CSV ou de jeton ici.

## 1. Mettre l'application en ligne

1. Sur GitHub, créez un dépôt **public** nommé `ouessbudget`.
2. Ouvrez **Add file > Upload files**, puis glissez-y tous les fichiers de ce dossier, y compris le dossier `icons`. Validez avec **Commit changes**.
3. Ouvrez **Settings > Pages**. Sous **Branch**, choisissez `main` et `/ (root)`, puis **Save**.
4. Après quelques minutes, l'application est disponible à l'adresse `https://VOTRE-NOM.github.io/ouessbudget/`.

## 2. Créer le dépôt privé des données

1. Créez un second dépôt nommé `ouessbudget-donnees`, en visibilité **Private**. Cochez **Add a README file**.
2. Dans les paramètres de votre compte, ouvrez **Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
3. Choisissez une date d'expiration.
4. Sous **Repository access**, prenez **Only select repositories** et sélectionnez seulement `ouessbudget-donnees`.
5. Sous **Permissions**, ajoutez **Contents** en **Read and write**. Rien d'autre.
6. Copiez le jeton. GitHub ne l'affiche qu'une fois.

## 3. Premier démarrage

1. Ouvrez l'adresse de l'application et créez votre mot de passe. **Il est impossible de le récupérer en cas d'oubli.**
2. Dans **Réglages**, saisissez vos entrées puis enregistrez le programme.
3. Dans **Réglages > Synchronisation GitHub**, indiquez votre nom GitHub, le dépôt privé et le jeton.

## 4. Installer sur le téléphone

- **iPhone** : ouvrez l'adresse dans Safari, puis Partager > Sur l'écran d'accueil.
- **Android** : ouvrez l'adresse dans Chrome, puis menu > Ajouter à l'écran d'accueil.

Lancez ensuite OuessBudget depuis son icône, touchez **J'avais déjà un budget**, puis utilisez votre lien de récupération et votre mot de passe. Vous pouvez créer un jeton par appareil : en cas de perte, vous ne révoquez que celui-là.

## Au quotidien

- **Noter une dépense** (bouton +) : montant, dépense, note et date. L'application additionne. Une dépense datée du mois suivant attend l'ouverture de ce mois.
- **Réglages > Dépenses fixes** : loyer, abonnements… préremplis au début de chaque mois.
- Un poste change de couleur à partir de 80 % du montant prévu.
- Après un bilan, l'application propose une sauvegarde si le budget n'est pas synchronisé.
- Le détail des dépenses notées est gardé pour les 12 derniers mois archivés. Les totaux sont gardés sans limite.

## Ne pas perdre son budget

Le budget est rangé, chiffré, dans le navigateur. Vider les **données de sites** du navigateur ou désinstaller l'application l'efface de l'appareil. Aucune application web ne peut l'empêcher. Gardez donc au moins une copie :

- **Avec un dépôt privé** : *Réglages > Obtenir mon lien de récupération*. Le lien et le mot de passe suffisent pour tout retrouver, sans jeton. Refaites-le après un changement de mot de passe ou de jeton.
- **Sans dépôt** : *Réglages > Télécharger une sauvegarde chiffrée*. Le fichier et le mot de passe suffisent. Si un dépôt est connecté, le fichier contient aussi son accès, chiffré.

Une seule fenêtre à la fois peut modifier le budget : la dernière déverrouillée prend la main.

## Postes

Dans **Réglages > Personnaliser les postes**, renommez, ajoutez ou supprimez des postes et leurs dépenses (8 postes au maximum). Le total doit faire 100 %. L'épargne est fixe. Les mois archivés gardent leurs anciens postes. La réserve d'un poste supprimé rejoint l'épargne.

## Devise

Dans **Réglages > Devise**, choisissez l'euro ou le franc CFA (FCFA, sans centimes). Changer de devise ne convertit pas les montants déjà saisis.

## Règles de calcul

- P = montant prévu, D = total dépensé, R = P − D.
- D1 est l'épargne **dépensée** dans le mois. Si vous n'y touchez pas, D1 = 0 et tout P1 rejoint la réserve.
- Un excédent R2, R5 ou R6 rejoint l'épargne. Un excédent R3 ou R4 s'accumule dans sa propre réserve. Ce choix se modifie dans Réglages.
- Un dépassement est pris dans la réserve d'épargne. Si elle ne suffit pas, elle devient négative et se rattrape avec l'épargne des mois suivants.
- Corriger un mois archivé recalcule toutes les réserves suivantes.

## Sécurité

- Chiffrement AES-256-GCM ; clé dérivée du mot de passe par PBKDF2-SHA256 (600 000 itérations). Le jeton est chiffré de la même façon sur l'appareil.
- GitHub voit la taille du fichier chiffré et les dates de modification, jamais les montants.
- Activez la double authentification sur GitHub : une personne qui contrôle votre compte pourrait modifier l'application.
- L'application refuse d'envoyer le budget vers un dépôt public.
- Jeton expiré : **Réglages > Déconnecter ce dépôt**, puis reconnectez-le avec un nouveau jeton.
