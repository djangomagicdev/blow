# BLOW — une odyssée blanche

**En ligne : [djangomagicdev.github.io/blow](https://djangomagicdev.github.io/blow/)**

Une œuvre web interactive en six actes sur la cocaïne : de la feuille andine au cristal, de la fête à la descente. Elle ne fait ni l'apologie de la drogue, ni la morale.

Une seule nuée d'environ 14 000 grains de poudre (WebGL) prend une forme différente à chaque acte, pendant qu'un cœur synthétique (Web Audio) bat avec elle.

| Acte | Forme | Ce qui se passe |
| --- | --- | --- |
| 0 · Prologue | le mot **BLOW** posé sur un miroir noir | la souris souffle sur la poudre, un clic la disperse |
| I · La feuille | une feuille d'*Erythroxylum coca*, avec ses deux nervures en arc | huit mille ans d'histoire andine |
| II · L'alchimie | un cristal hexagonal qui pousse depuis son centre | 1860 → 1961, de Niemann à l'ONU |
| III · La fête | une boule à facettes et ses reflets sur les murs | le pouls monte de 82 à 174 bpm, « encore » |
| IV · La route | un flux des Andes jusqu'à la rue | le prix d'un kilo multiplié par 140 |
| V · La descente | tout retombe et s'entasse en neige | rythme cardiaque irrégulier |
| VI · Blanc | une poussière dans la lumière | « Tout ce qui est blanc n'est pas neige. » |

## Technique

- HTML, CSS et JavaScript, sans framework, sans build, sans dépendance (à part Google Fonts).
- Les particules sont rendues en `gl.POINTS` avec un mélange additif. Le miroir du prologue est une seconde passe retournée et ondulée dans le vertex shader.
- Les formes sont obtenues en dessinant sur un canvas hors champ (texte, courbes de Bézier, cristal procédural), puis en tirant des points au hasard sur les pixels allumés.
- Tout le son est synthétisé en direct : drone filtré, battements « lub-dub », charleston, carillons pentatoniques, souffle bruité qui suit la vitesse de la souris, réverbération à convolution.
- Repli en Canvas 2D si WebGL est absent. `prefers-reduced-motion` est respecté. La page fonctionne au tactile et reste lisible sans JavaScript.

## Mise en ligne sur GitHub Pages

```bash
git init && git add . && git commit -m "BLOW"
gh repo create blow --public --source=. --push
gh api -X POST repos/{owner}/blow/pages -f "source[branch]=main" -f "source[path]=/"
```

Ou depuis l'interface : **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.

La page sera servie à l'adresse `https://<utilisateur>.github.io/blow/`.

## Aperçu en local

Ouvre `index.html` directement dans un navigateur, ou lance :

```bash
python3 -m http.server 8000
```

## Sources

- ONUDC, *Rapport mondial sur les drogues* 2024 : production de 2022 et nombre de consommateurs.
- Dillehay et al., *Antiquity*, 2010 : coca mâchée il y a environ 8 000 ans au nord du Pérou.
- Mittleman et al., *Circulation*, 1999 : risque d'infarctus dans l'heure qui suit la prise.
- Les prix au kilo sont des ordres de grandeur.

---

Besoin d'en parler ? **Drogues Info Service** : 0 800 23 13 13, appel gratuit et anonyme, [drogues-info-service.fr](https://www.drogues-info-service.fr).
