# Fremdbibliotheken

| Datei | Bibliothek | Version | Lizenz | Quelle |
|---|---|---|---|---|
| `xlsx.full.min.js` | SheetJS Community Edition | 0.20.3 | Apache-2.0 (`LICENSE-SheetJS.txt`) | `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` → `package/dist/xlsx.full.min.js` |
| `jspdf.umd.min.js` | jsPDF | 4.2.1 | MIT (`LICENSE-jsPDF.txt`) | npm `jspdf@4.2.1` → `package/dist/jspdf.umd.min.js` |
| `jspdf.plugin.autotable.min.js` | jsPDF-AutoTable | 5.0.9 | MIT (`LICENSE-jspdf-autotable.txt`) | npm `jspdf-autotable@5.0.9` → `package/dist/jspdf.plugin.autotable.min.js` |
| `qrcode.js` | qrcode-generator (Kazuhiko Arase) | 1.4.4 | MIT (`LICENSE-qrcode-generator.txt`) | npm `qrcode-generator@1.4.4` → `package/qrcode.js` |

SHA-256 `xlsx.full.min.js`: `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41`  
SHA-256 `jspdf.umd.min.js`: `e6551fcdc32f09d6853b2c5126d18d01d9447e0da618a41a11ebeee0f6c20d54`  
SHA-256 `jspdf.plugin.autotable.min.js`: `83dd8e5ae29436bd3d3ef4f4a915125b3951264994c25de0359d3fbd105abe15`  
SHA-256 `qrcode.js`: `18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780`

SheetJS wird nur von `import.js` beim Öffnen einer Excel-Datei nachgeladen, jsPDF/AutoTable nur von
`pdf.js` beim ersten PDF-Export, qrcode-generator nur von `app.js` beim ersten QR-Code (Anmelde-Link). Beide stehen bewusst nicht in der Vorab-Liste des Service Workers (`sw.js`). Aktualisieren: neue Version von
cdn.sheetjs.com holen, Datei und Lizenz ersetzen, Version und Prüfsumme hier anpassen.
