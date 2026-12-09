# Mixed multi-photo collection

In Multi-Photo Studio, open the collapsed Mixed catalog (Karma in Turkish), choose Comic Heroes, then Continue to camera. The template uses exactly four photographs: upper-left panel, upper-right panel, lower-left panel and lower-right panel. The existing session resumes saved capture progress. The finished JPEG is 1200 × 1800 at 300 dpi; preview, print, direct download and QR delivery use the existing filmstrip result. No migration is needed.

The first row is Mixed / Happy Birthday / Signature Strip / New Year. New Year takes 40% of the available row width and the other three take 20% each. Mixed starts collapsed. Opening another collection closes Mixed.

Artwork: backend/app/assets/mixed-comic-heroes.png. Prepared with the built-in image tool. Prompt: preserve canvas, all comic artwork and lettering, and panel shapes; clear only the four gray photo openings; retain POW and overlapping decorations. The compositor removes residual alpha opacity at render time and uses measured panels.

Manual check: open/close Mixed using touch, select Comic Heroes in English and Turkish, capture four distinct subjects, reload midway, then verify panel order and preservation of lettering and POW. Compare preview with the downloaded, printed and QR-delivered image.

## Single-photo Paint layouts

Single Photo → Classic Studio → Mixed (Karma) offers Classic Paint · Portrait and Classic Paint · Landscape. The catalog starts collapsed and uses the existing single-photo frame previews, local render queue, download, QR and print actions. No migration is needed.

Original supplied artwork is copied unchanged to backend/app/assets/mixed-paint-portrait.png and mixed-paint-landscape.png. Runtime composition replaces only the white Paint canvas. Menu text and all interface controls are preserved. The layouts are decorative photo frames, not an interactive drawing application.
