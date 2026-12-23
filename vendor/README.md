# Vendored packages

`xlsx-0.20.3.tgz` is SheetJS Community Edition 0.20.3, unchanged, from
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. Licence: Apache-2.0,
in the package. It writes the XLSX export and is built into the page.

It is kept here because the npm registry stops at 0.18.5, which has open
security advisories (GHSA-4r6h-8v6p-xvw6, GHSA-5pgg-2g8v-p4x9). With the file
in the repository, `npm ci` needs no other site.
