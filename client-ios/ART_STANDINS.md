# Stand-in artwork

The original iPhone PNGs in git are empty. These files are stand-ins so the Cell411 target can compile and be tested. They are not the released art. iER, RO112, and GTA catalogs were left empty.

- Matching Android drawables were copied from `client-android` and scaled to the iPhone filenames. The home-screen icon and `logo` imageset use Android `res/drawable/logo.png`.
- Country flags are from [flag-icons](https://github.com/lipis/flag-icons) (MIT). `an` and `sw` have no flag in that set and are gray placeholders.
- Buttons, map pins, payment labels, the splash, and alert slices that had no Android file and no surviving pixels are drawn from [Lucide 0.562.0](https://github.com/lucide-icons/lucide) (ISC). Portions derived from Feather are MIT. Lucide does not include brand marks, so Facebook and Google+ buttons are a generic share icon.

Do not send a released build out with these stand-ins without saying so.
