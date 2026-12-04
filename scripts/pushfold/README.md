# Push / fold data

Regenerates `src/gto/pushfold-data.ts`. Run from this folder:

    node eqgen.mjs 40000   # all-in equity of every pair of the 169 starting hands -> eq.json (about a minute)
    node nash.mjs test     # sanity check: heads-up 10BB should push ~58%, call ~37%
    node gen.mjs           # Nash push and call ranges for 2-20BB, with and without a 1BB big-blind ante

The solve is chip EV, every stack equal, and only the first player to call is considered.
