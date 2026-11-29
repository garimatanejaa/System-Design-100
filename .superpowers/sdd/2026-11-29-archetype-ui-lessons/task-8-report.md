# Task 8 report
Home/header restyle. hasDesign added to IndexEntry (scripts/build-content.ts) + tests (true for q00-sample, false when design removed). ProblemList: hero, search, category groups of question cards (badge, counts, ProgressBar, Start/Continue/Review label, green check when finished); progress read in effect via safe storage wrappers. Header: streak/XP pills read after mount. RecentPractice restyled (classes only). CSS: .q-card hover lift/press, focus-visible ring, reduced motion, 375px wrap.
Tests: vitest 21 files/201 tests pass; verify, build:content, next build pass.
Note: card is a single Link; the Start button is a styled span (no nested interactive).
