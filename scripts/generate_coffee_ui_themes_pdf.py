import os
import subprocess
import shutil

HTML_CONTENT = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Coffee Shop Mobile App Themes & UI Design</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Outfit:wght@400;500;600;700;800&display=swap');

  @page {
    size: A4 portrait;
    margin: 0;
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  body {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
    color: #2D241E;
    background: #FFFFFF;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .page {
    width: 210mm;
    height: 297mm;
    page-break-after: always;
    position: relative;
    padding: 12mm 10mm 10mm 10mm;
    overflow: hidden;
    background: #FCFAF8;
  }

  /* Header Bar */
  .page-header {
    border-bottom: 1.5px solid #EAE0D6;
    padding-bottom: 7px;
    margin-bottom: 10px;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
  }
  .header-left h1 {
    font-family: 'Outfit', sans-serif;
    font-size: 17px;
    font-weight: 800;
    letter-spacing: -0.2px;
    color: #22140D;
    text-transform: uppercase;
  }
  .header-left p {
    font-size: 8.5px;
    color: #8C7667;
    margin-top: 1px;
    font-weight: 500;
  }
  .header-tag {
    background: #EFE6DD;
    color: #634E41;
    font-size: 7.5px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 12px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  /* Page Footer */
  .page-footer {
    position: absolute;
    bottom: 6mm;
    left: 10mm;
    right: 10mm;
    display: flex;
    justify-content: space-between;
    font-size: 7px;
    color: #9C897C;
    border-top: 1px solid #EAE0D6;
    padding-top: 4px;
  }

  /* ─────────────────────────────────────────────────────────────
     PHONE SHELL STYLING
  ───────────────────────────────────────────────────────────── */
  .phone-row {
    display: flex;
    justify-content: space-between;
    gap: 5.5mm;
    margin-top: 8px;
  }

  .phone {
    width: 34.5mm;
    height: 74mm;
    background: #FFFFFF;
    border-radius: 15px;
    border: 2px solid #201712;
    box-shadow: 0 4px 14px rgba(32, 23, 18, 0.12);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
    font-size: 5px;
  }

  .phone.dark-frame {
    border-color: #382A22;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
  }

  /* Phone Status Bar */
  .p-status {
    height: 4mm;
    padding: 0 3mm;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 4px;
    font-weight: 700;
  }
  .p-notch {
    width: 9mm;
    height: 2mm;
    background: #000000;
    border-radius: 2mm;
  }

  /* Phone Bottom Nav Bar */
  .p-nav {
    height: 5.5mm;
    border-top: 0.5px solid rgba(0,0,0,0.06);
    display: flex;
    justify-content: space-around;
    align-items: center;
    padding: 0 2mm;
    font-size: 4px;
    font-weight: 600;
    margin-top: auto;
    background: #FFFFFF;
  }
  .p-nav-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5px;
    opacity: 0.6;
  }
  .p-nav-item.active {
    opacity: 1;
    font-weight: 800;
  }
  .p-nav-icon {
    font-size: 5px;
  }

  /* Internal Screens */
  .p-body {
    flex: 1;
    padding: 2.2mm;
    display: flex;
    flex-direction: column;
    gap: 1.6mm;
    overflow: hidden;
  }

  /* Card components */
  .card {
    border-radius: 4px;
    padding: 2mm;
  }
  .badge {
    display: inline-block;
    padding: 1px 3px;
    border-radius: 3px;
    font-size: 3.8px;
    font-weight: 700;
  }
  .btn {
    border-radius: 3px;
    padding: 1.5mm 2mm;
    text-align: center;
    font-weight: 800;
    font-size: 4.5px;
    display: block;
    text-decoration: none;
  }

  /* ─────────────────────────────────────────────────────────────
     PALETTE & NOTES STRIP (Pages 2-6)
  ───────────────────────────────────────────────────────────── */
  .theme-spec {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4mm;
    background: #FFFFFF;
    border: 1px solid #EAE0D6;
    border-radius: 6px;
    padding: 3mm 4mm;
    margin-bottom: 5mm;
  }
  .theme-title-area h2 {
    font-family: 'Outfit', sans-serif;
    font-size: 13px;
    font-weight: 800;
    color: #1F150E;
  }
  .theme-title-area p {
    font-size: 7.5px;
    color: #7A685D;
    margin-top: 1px;
    line-height: 1.3;
  }
  .swatches {
    display: flex;
    gap: 3mm;
    align-items: center;
    justify-content: flex-end;
  }
  .swatch {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
  }
  .swatch-color {
    width: 6mm;
    height: 6mm;
    border-radius: 50%;
    border: 1px solid rgba(0,0,0,0.1);
  }
  .swatch-name {
    font-size: 4.5px;
    font-weight: 700;
    color: #4A3C33;
  }
  .swatch-hex {
    font-size: 4px;
    color: #9C897C;
    font-family: monospace;
  }

  .screen-labels {
    display: flex;
    justify-content: space-between;
    margin-bottom: 2mm;
    padding: 0 1mm;
  }
  .screen-label {
    width: 34.5mm;
    text-align: center;
    font-size: 6.5px;
    font-weight: 800;
    color: #382A22;
    text-transform: uppercase;
    letter-spacing: 0.3px;
  }

  /* ─────────────────────────────────────────────────────────────
     PAGE 1 COMPARISON STYLES
  ───────────────────────────────────────────────────────────── */
  .comparison-grid {
    display: flex;
    justify-content: space-between;
    gap: 4.5mm;
  }
  .theme-card-col {
    width: 35.5mm;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2mm;
  }
  .theme-summary-box {
    width: 100%;
    background: #FFFFFF;
    border: 1px solid #EAE0D6;
    border-radius: 5px;
    padding: 2mm;
    text-align: center;
  }
  .theme-summary-box h3 {
    font-size: 7px;
    font-weight: 800;
    color: #22140D;
  }
  .theme-summary-box p {
    font-size: 5px;
    color: #7A685D;
    margin-top: 1px;
    line-height: 1.25;
  }
  .mini-swatches {
    display: flex;
    justify-content: center;
    gap: 1.5mm;
    margin-top: 1.5mm;
  }
  .mini-dot {
    width: 3.5mm;
    height: 3.5mm;
    border-radius: 50%;
    border: 0.5px solid rgba(0,0,0,0.1);
  }
</style>
</head>
<body>

<!-- ═════════════════════════════════════════════════════════════
     PAGE 1: THEME COMPARISON OVERVIEW
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="header-left">
      <h1>COFFEE SHOP · MOBILE UI THEME COMPARISON</h1>
      <p>Five signature visual directions for the customer Home screen. Pick the look that defines your cafe brand.</p>
    </div>
    <div class="header-tag">Five Distinct Looks</div>
  </div>

  <div class="comparison-grid">

    <!-- THEME 1 -->
    <div class="theme-card-col">
      <div class="theme-summary-box">
        <h3>1. Velvet Espresso</h3>
        <p>Rich roast, golden caramel foam, and warm cream. High-end boutique cafe vibe.</p>
        <div class="mini-swatches">
          <div class="mini-dot" style="background:#20120B"></div>
          <div class="mini-dot" style="background:#C68642"></div>
          <div class="mini-dot" style="background:#FAF6F0"></div>
        </div>
      </div>

      <!-- Phone Shell (Home Theme 1) -->
      <div class="phone" style="background:#FAF6F0;">
        <div class="p-status" style="color:#20120B;">
          <span>9:41</span><div class="p-notch"></div><span>●●</span>
        </div>
        <div class="p-body">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:4px; color:#8C7667;">GOOD MORNING</div>
              <div style="font-size:6.5px; font-weight:800; color:#20120B;">Samad ☕</div>
            </div>
            <div style="width:6mm; height:6mm; border-radius:50%; background:#20120B; color:#C68642; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">S</div>
          </div>
          <!-- Usual Card -->
          <div class="card" style="background:#20120B; color:#FFFFFF;">
            <div style="display:flex; justify-content:space-between;">
              <span class="badge" style="background:#C68642; color:#FFFFFF;">YOUR USUAL</span>
              <span style="font-size:4px; color:#E0D0C5;">Table #4</span>
            </div>
            <div style="font-size:5.5px; font-weight:700; margin-top:1mm;">Iced Caramel Latte</div>
            <div style="font-size:4px; color:#C68642;">Oat Milk • Less Ice • 2 Shots</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.5mm;">
              <span style="font-size:5.5px; font-weight:800;">PKR 520</span>
              <span class="btn" style="background:#C68642; color:#FFFFFF; padding:1mm 2mm; font-size:4px;">Reorder</span>
            </div>
          </div>
          <!-- Categories -->
          <div style="display:flex; gap:1mm; overflow:hidden;">
            <span class="badge" style="background:#C68642; color:#FFFFFF;">Espresso</span>
            <span class="badge" style="background:#EDE3D8; color:#3E291C;">Cold Brew</span>
            <span class="badge" style="background:#EDE3D8; color:#3E291C;">Bakery</span>
          </div>
          <!-- Item Card -->
          <div class="card" style="background:#FFFFFF; border:0.5px solid #EAE0D6; display:flex; gap:1.5mm; align-items:center;">
            <div style="width:7mm; height:7mm; background:#F2E9DE; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:6px;">☕</div>
            <div style="flex:1;">
              <div style="font-weight:700; font-size:4.8px; color:#20120B;">Oat Flat White</div>
              <div style="font-size:3.8px; color:#8C7667;">Velvety microfoam</div>
              <div style="font-weight:800; font-size:4.5px; color:#C68642;">PKR 440</div>
            </div>
            <span style="background:#20120B; color:#FFFFFF; border-radius:50%; width:4mm; height:4mm; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4px;">+</span>
          </div>
        </div>
        <div class="p-nav">
          <div class="p-nav-item active" style="color:#20120B;"><span>☕</span>Home</div>
          <div class="p-nav-item"><span>📖</span>Menu</div>
          <div class="p-nav-item"><span>🏷️</span>Offers</div>
          <div class="p-nav-item"><span>👤</span>Profile</div>
        </div>
      </div>
    </div>

    <!-- THEME 2 -->
    <div class="theme-card-col">
      <div class="theme-summary-box">
        <h3>2. Matcha & Oat</h3>
        <p>Nordic minimalist organic aesthetic with serene forest greens and soft oatmeal.</p>
        <div class="mini-swatches">
          <div class="mini-dot" style="background:#284B3D"></div>
          <div class="mini-dot" style="background:#EADBCE"></div>
          <div class="mini-dot" style="background:#F2F6F4"></div>
        </div>
      </div>

      <!-- Phone Shell (Home Theme 2) -->
      <div class="phone" style="background:#F7F9F8;">
        <div class="p-status" style="color:#284B3D;">
          <span>9:41</span><div class="p-notch"></div><span>●●</span>
        </div>
        <div class="p-body">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:4px; color:#5D756A;">ORGANIC CAFE</div>
              <div style="font-size:6.5px; font-weight:800; color:#284B3D;">Komorebi 🍵</div>
            </div>
            <div style="width:6mm; height:6mm; border-radius:50%; background:#284B3D; color:#FFFFFF; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">K</div>
          </div>
          <!-- Clean Card -->
          <div class="card" style="background:#FFFFFF; border:1px solid #D5E2DC; color:#284B3D;">
            <div style="display:flex; justify-content:space-between;">
              <span class="badge" style="background:#E3EDE7; color:#284B3D;">DAILY STAMP (5/8)</span>
              <span style="font-size:4px; color:#5D756A;">Pickup</span>
            </div>
            <div style="font-size:5.5px; font-weight:700; margin-top:1mm;">Ceremonial Matcha Latte</div>
            <div style="font-size:4px; color:#5D756A;">Oat Milk • Light Sweetness</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.5mm;">
              <span style="font-size:5.5px; font-weight:800; color:#284B3D;">PKR 580</span>
              <span class="btn" style="background:#284B3D; color:#FFFFFF; padding:1mm 2mm; font-size:4px;">Order</span>
            </div>
          </div>
          <!-- Categories -->
          <div style="display:flex; gap:1mm; overflow:hidden;">
            <span class="badge" style="background:#284B3D; color:#FFFFFF;">Matcha</span>
            <span class="badge" style="background:#E7EEEA; color:#284B3D;">Pour Over</span>
            <span class="badge" style="background:#E7EEEA; color:#284B3D;">Pastries</span>
          </div>
          <!-- Item Card -->
          <div class="card" style="background:#FFFFFF; border:0.5px solid #D5E2DC; display:flex; gap:1.5mm; align-items:center;">
            <div style="width:7mm; height:7mm; background:#EBF2ED; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:6px;">🍵</div>
            <div style="flex:1;">
              <div style="font-weight:700; font-size:4.8px; color:#284B3D;">Iced Hojicha Latte</div>
              <div style="font-size:3.8px; color:#5D756A;">Roasted Japanese Green Tea</div>
              <div style="font-weight:800; font-size:4.5px; color:#284B3D;">PKR 540</div>
            </div>
            <span style="background:#284B3D; color:#FFFFFF; border-radius:50%; width:4mm; height:4mm; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4px;">+</span>
          </div>
        </div>
        <div class="p-nav">
          <div class="p-nav-item active" style="color:#284B3D;"><span>🍵</span>Home</div>
          <div class="p-nav-item"><span>📖</span>Menu</div>
          <div class="p-nav-item"><span>🏷️</span>Stamp</div>
          <div class="p-nav-item"><span>👤</span>Profile</div>
        </div>
      </div>
    </div>

    <!-- THEME 3 -->
    <div class="theme-card-col">
      <div class="theme-summary-box">
        <h3>3. Caramel Roast</h3>
        <p>Warm bakery roastery with golden honey, hazelnut, and freshly baked aromas.</p>
        <div class="mini-swatches">
          <div class="mini-dot" style="background:#4E2C1D"></div>
          <div class="mini-dot" style="background:#D9822B"></div>
          <div class="mini-dot" style="background:#FFF8EE"></div>
        </div>
      </div>

      <!-- Phone Shell (Home Theme 3) -->
      <div class="phone" style="background:#FFF9F2;">
        <div class="p-status" style="color:#4E2C1D;">
          <span>9:41</span><div class="p-notch"></div><span>●●</span>
        </div>
        <div class="p-body">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:4px; color:#8C624D;">BAKERY & CAFE</div>
              <div style="font-size:6.5px; font-weight:800; color:#4E2C1D;">The Honey Bean 🥐</div>
            </div>
            <div style="width:6mm; height:6mm; border-radius:50%; background:#D9822B; color:#FFFFFF; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">H</div>
          </div>
          <!-- Warm Card -->
          <div class="card" style="background:#FFEED9; border:1px solid #FCD4A5; color:#4E2C1D;">
            <div style="display:flex; justify-content:space-between;">
              <span class="badge" style="background:#D9822B; color:#FFFFFF;">MORNING COMBO</span>
              <span style="font-size:4px; color:#8C624D;">Fresh Baked</span>
            </div>
            <div style="font-size:5.5px; font-weight:700; margin-top:1mm;">Cappuccino + Butter Croissant</div>
            <div style="font-size:4px; color:#8C624D;">Save PKR 150 on bundle</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.5mm;">
              <span style="font-size:5.5px; font-weight:800; color:#D9822B;">PKR 650</span>
              <span class="btn" style="background:#4E2C1D; color:#FFFFFF; padding:1mm 2mm; font-size:4px;">Add</span>
            </div>
          </div>
          <!-- Categories -->
          <div style="display:flex; gap:1mm; overflow:hidden;">
            <span class="badge" style="background:#D9822B; color:#FFFFFF;">Combos</span>
            <span class="badge" style="background:#F7E2CE; color:#4E2C1D;">Croissants</span>
            <span class="badge" style="background:#F7E2CE; color:#4E2C1D;">Roasts</span>
          </div>
          <!-- Item Card -->
          <div class="card" style="background:#FFFFFF; border:0.5px solid #FCD4A5; display:flex; gap:1.5mm; align-items:center;">
            <div style="width:7mm; height:7mm; background:#FFF1E0; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:6px;">🥐</div>
            <div style="flex:1;">
              <div style="font-weight:700; font-size:4.8px; color:#4E2C1D;">Pain au Chocolat</div>
              <div style="font-size:3.8px; color:#8C624D;">Belgian dark chocolate</div>
              <div style="font-weight:800; font-size:4.5px; color:#D9822B;">PKR 320</div>
            </div>
            <span style="background:#D9822B; color:#FFFFFF; border-radius:50%; width:4mm; height:4mm; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4px;">+</span>
          </div>
        </div>
        <div class="p-nav">
          <div class="p-nav-item active" style="color:#D9822B;"><span>🥐</span>Home</div>
          <div class="p-nav-item"><span>📖</span>Bakery</div>
          <div class="p-nav-item"><span>🎁</span>Deals</div>
          <div class="p-nav-item"><span>👤</span>Account</div>
        </div>
      </div>
    </div>

    <!-- THEME 4 (DARK MODE) -->
    <div class="theme-card-col">
      <div class="theme-summary-box">
        <h3>4. Midnight Roast</h3>
        <p>Urban craft night coffee bar. Deep charcoal with glowing electric amber neons.</p>
        <div class="mini-swatches">
          <div class="mini-dot" style="background:#100D0B"></div>
          <div class="mini-dot" style="background:#FF9A3C"></div>
          <div class="mini-dot" style="background:#1E1612"></div>
        </div>
      </div>

      <!-- Phone Shell (Home Theme 4 - Dark) -->
      <div class="phone dark-frame" style="background:#100D0B; color:#F5ECE6;">
        <div class="p-status" style="color:#F5ECE6;">
          <span>9:41</span><div class="p-notch" style="background:#2A1F18;"></div><span>●●</span>
        </div>
        <div class="p-body">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:4px; color:#9E8272;">NIGHT CRAFT BAR</div>
              <div style="font-size:6.5px; font-weight:800; color:#FFFFFF;">Nocturne ⚡</div>
            </div>
            <div style="width:6mm; height:6mm; border-radius:50%; background:#FF9A3C; color:#100D0B; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">N</div>
          </div>
          <!-- Dark Glowing Card -->
          <div class="card" style="background:#1D1511; border:1px solid #FF9A3C44; color:#FFFFFF;">
            <div style="display:flex; justify-content:space-between;">
              <span class="badge" style="background:#FF9A3C; color:#100D0B;">NITRO TAP</span>
              <span style="font-size:4px; color:#FF9A3C;">Cold Pull</span>
            </div>
            <div style="font-size:5.5px; font-weight:700; margin-top:1mm;">Cascade Nitro Cold Brew</div>
            <div style="font-size:4px; color:#A89082;">Infused Nitrogen • Velvet Head</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.5mm;">
              <span style="font-size:5.5px; font-weight:800; color:#FF9A3C;">PKR 590</span>
              <span class="btn" style="background:#FF9A3C; color:#100D0B; padding:1mm 2mm; font-size:4px;">Tap In</span>
            </div>
          </div>
          <!-- Categories -->
          <div style="display:flex; gap:1mm; overflow:hidden;">
            <span class="badge" style="background:#FF9A3C; color:#100D0B;">Nitro</span>
            <span class="badge" style="background:#251B15; color:#A89082;">Espresso</span>
            <span class="badge" style="background:#251B15; color:#A89082;">Beans</span>
          </div>
          <!-- Item Card -->
          <div class="card" style="background:#18110E; border:0.5px solid #2B1E17; display:flex; gap:1.5mm; align-items:center;">
            <div style="width:7mm; height:7mm; background:#2A1D16; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:6px;">⚡</div>
            <div style="flex:1;">
              <div style="font-weight:700; font-size:4.8px; color:#FFFFFF;">Dark Mocha Cortado</div>
              <div style="font-size:3.8px; color:#9E8272;">70% Madagascar Cocoa</div>
              <div style="font-weight:800; font-size:4.5px; color:#FF9A3C;">PKR 480</div>
            </div>
            <span style="background:#FF9A3C; color:#100D0B; border-radius:50%; width:4mm; height:4mm; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4px;">+</span>
          </div>
        </div>
        <div class="p-nav" style="background:#150F0C; border-color:#261B15; color:#FFFFFF;">
          <div class="p-nav-item active" style="color:#FF9A3C;"><span>☕</span>Bar</div>
          <div class="p-nav-item"><span>📖</span>Taps</div>
          <div class="p-nav-item"><span>🎟️</span>Pass</div>
          <div class="p-nav-item"><span>👤</span>Profile</div>
        </div>
      </div>
    </div>

    <!-- THEME 5 -->
    <div class="theme-card-col">
      <div class="theme-summary-box">
        <h3>5. Berry Frappe</h3>
        <p>Vibrant modern cafe. Berry mauve, strawberry foam, and colorful treats.</p>
        <div class="mini-swatches">
          <div class="mini-dot" style="background:#6D214F"></div>
          <div class="mini-dot" style="background:#E84393"></div>
          <div class="mini-dot" style="background:#FFF5F8"></div>
        </div>
      </div>

      <!-- Phone Shell (Home Theme 5) -->
      <div class="phone" style="background:#FFF7FA;">
        <div class="p-status" style="color:#6D214F;">
          <span>9:41</span><div class="p-notch"></div><span>●●</span>
        </div>
        <div class="p-body">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:4px; color:#A8587C;">SWEET TREATS</div>
              <div style="font-size:6.5px; font-weight:800; color:#6D214F;">Berry & Brew 🍓</div>
            </div>
            <div style="width:6mm; height:6mm; border-radius:50%; background:#E84393; color:#FFFFFF; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">B</div>
          </div>
          <!-- Berry Card -->
          <div class="card" style="background:#FDE8F1; border:1px solid #F9BED8; color:#6D214F;">
            <div style="display:flex; justify-content:space-between;">
              <span class="badge" style="background:#E84393; color:#FFFFFF;">POPULAR</span>
              <span style="font-size:4px; color:#A8587C;">Seasonal</span>
            </div>
            <div style="font-size:5.5px; font-weight:700; margin-top:1mm;">Strawberry Cream Frappe</div>
            <div style="font-size:4px; color:#A8587C;">Whipped Cream • Berry Glaze</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.5mm;">
              <span style="font-size:5.5px; font-weight:800; color:#E84393;">PKR 620</span>
              <span class="btn" style="background:#6D214F; color:#FFFFFF; padding:1mm 2mm; font-size:4px;">Sip</span>
            </div>
          </div>
          <!-- Categories -->
          <div style="display:flex; gap:1mm; overflow:hidden;">
            <span class="badge" style="background:#E84393; color:#FFFFFF;">Frappes</span>
            <span class="badge" style="background:#F9DCE8; color:#6D214F;">Iced Tea</span>
            <span class="badge" style="background:#F9DCE8; color:#6D214F;">Pastries</span>
          </div>
          <!-- Item Card -->
          <div class="card" style="background:#FFFFFF; border:0.5px solid #F9BED8; display:flex; gap:1.5mm; align-items:center;">
            <div style="width:7mm; height:7mm; background:#FDECF4; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:6px;">🍓</div>
            <div style="flex:1;">
              <div style="font-weight:700; font-size:4.8px; color:#6D214F;">Blueberry Muffin</div>
              <div style="font-size:3.8px; color:#A8587C;">Fresh orchard berries</div>
              <div style="font-weight:800; font-size:4.5px; color:#E84393;">PKR 290</div>
            </div>
            <span style="background:#E84393; color:#FFFFFF; border-radius:50%; width:4mm; height:4mm; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4px;">+</span>
          </div>
        </div>
        <div class="p-nav">
          <div class="p-nav-item active" style="color:#E84393;"><span>🍓</span>Home</div>
          <div class="p-nav-item"><span>📖</span>Sweets</div>
          <div class="p-nav-item"><span>✨</span>Rewards</div>
          <div class="p-nav-item"><span>👤</span>Profile</div>
        </div>
      </div>
    </div>

  </div>

  <div class="page-footer">
    <span>Coffee Shop Mobile UI Systems · Overview of 5 Theme Directions</span>
    <span>Page 1 of 6</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 2: THEME 1 DETAIL (VELVET ESPRESSO)
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="header-left">
      <h1>THEME 1 · VELVET ESPRESSO (RECOMMENDED)</h1>
      <p>Artisanal third-wave specialty cafe. Rich coffee roast, caramel gold, warm cream foam, and luxury typography.</p>
    </div>
    <div class="header-tag">Five Key Screens</div>
  </div>

  <div class="theme-spec">
    <div class="theme-title-area">
      <h2>Velvet Espresso Brand Tokens</h2>
      <p><b>Mood:</b> Warm, luxurious, sensory, premium boutique cafe.<br/>
         <b>Shapes:</b> 16px soft radii, dual-shade card elevation, caramel pill badges.<br/>
         <b>Best for:</b> High-ticket specialty roasteries, pour-overs & artisanal beans.</p>
    </div>
    <div class="swatches">
      <div class="swatch"><div class="swatch-color" style="background:#20120B"></div><span class="swatch-name">Espresso</span><span class="swatch-hex">#20120B</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#C68642"></div><span class="swatch-name">Caramel</span><span class="swatch-hex">#C68642</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#9E5A38"></div><span class="swatch-name">Roast</span><span class="swatch-hex">#9E5A38</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#FAF6F0"></div><span class="swatch-name">Milk</span><span class="swatch-hex">#FAF6F0</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#2D6A4F"></div><span class="swatch-name">Ready</span><span class="swatch-hex">#2D6A4F</span></div>
    </div>
  </div>

  <div class="screen-labels">
    <div class="screen-label">1. Home Screen</div>
    <div class="screen-label">2. Customizer</div>
    <div class="screen-label">3. Cart & Pickup</div>
    <div class="screen-label">4. Brew Tracker</div>
    <div class="screen-label">5. Barista KDS</div>
  </div>

  <div class="phone-row">

    <!-- 1. HOME -->
    <div class="phone" style="background:#FAF6F0;">
      <div class="p-status" style="color:#20120B;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div><div style="font-size:3.8px; color:#8C7667;">GOOD MORNING</div><div style="font-size:6px; font-weight:800; color:#20120B;">Hamza ☕</div></div>
          <span style="font-size:4px; background:#EDE3D8; padding:1px 3px; border-radius:3px; font-weight:700;">Counter #2</span>
        </div>
        <div class="card" style="background:#20120B; color:#FFFFFF;">
          <span class="badge" style="background:#C68642; color:#FFFFFF;">YOUR USUAL</span>
          <div style="font-size:5px; font-weight:700; margin-top:0.8mm;">Iced Vanilla Oat Latte</div>
          <div style="font-size:3.8px; color:#D2B8A3;">Large • Oat Milk • 2 Pumps Vanilla</div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.2mm;">
            <span style="font-size:5px; font-weight:800;">PKR 540</span>
            <span class="btn" style="background:#C68642; color:#FFFFFF; padding:0.8mm 1.6mm; font-size:3.8px;">Reorder</span>
          </div>
        </div>
        <div style="display:flex; gap:1mm;">
          <span class="badge" style="background:#C68642; color:#FFFFFF;">Hot</span>
          <span class="badge" style="background:#EDE3D8; color:#3E291C;">Iced</span>
          <span class="badge" style="background:#EDE3D8; color:#3E291C;">Pastry</span>
        </div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #EAE0D6; display:flex; gap:1.2mm; align-items:center;">
          <div style="width:6mm; height:6mm; background:#F2E9DE; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:5px;">☕</div>
          <div style="flex:1;">
            <div style="font-weight:700; font-size:4.5px;">Spanish Latte</div>
            <div style="font-size:3.5px; color:#8C7667;">Sweet condensed milk</div>
            <div style="font-weight:800; font-size:4.2px; color:#C68642;">PKR 490</div>
          </div>
          <span style="background:#20120B; color:#FFFFFF; border-radius:50%; width:3.5mm; height:3.5mm; display:flex; align-items:center; justify-content:center; font-size:3.8px;">+</span>
        </div>
      </div>
      <div class="p-nav"><div class="p-nav-item active" style="color:#20120B;"><span>☕</span>Home</div><div class="p-nav-item"><span>📖</span>Menu</div><div class="p-nav-item"><span>🏷️</span>Wallet</div><div class="p-nav-item"><span>👤</span>Profile</div></div>
    </div>

    <!-- 2. CUSTOMIZER -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#20120B;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-size:4.5px; font-weight:700; color:#8C7667;">‹ BACK</div>
        <div style="text-align:center;">
          <div style="width:14mm; height:14mm; background:#F5EBE1; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:10px;">☕</div>
          <div style="font-weight:800; font-size:6px; color:#20120B; margin-top:1mm;">Caramel Macchiato</div>
          <div style="font-size:3.8px; color:#8C7667;">Fresh espresso layered over vanilla milk</div>
        </div>
        <!-- Size Selector -->
        <div>
          <div style="font-size:4px; font-weight:700; color:#20120B; margin-bottom:0.5mm;">CUP SIZE</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#EDE3D8; color:#3E291C; flex:1; text-align:center;">S (8oz)</span>
            <span class="badge" style="background:#C68642; color:#FFFFFF; flex:1; text-align:center;">R (12oz)</span>
            <span class="badge" style="background:#EDE3D8; color:#3E291C; flex:1; text-align:center;">L (16oz)</span>
          </div>
        </div>
        <!-- Milk -->
        <div>
          <div style="font-size:4px; font-weight:700; color:#20120B; margin-bottom:0.5mm;">MILK SELECTION</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#C68642; color:#FFFFFF;">Dairy</span>
            <span class="badge" style="background:#EDE3D8; color:#3E291C;">Oat +120</span>
            <span class="badge" style="background:#EDE3D8; color:#3E291C;">Almond</span>
          </div>
        </div>
        <!-- Sweetness -->
        <div style="background:#FAF6F0; padding:1.5mm; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-size:3.8px;">
            <span>Sweetness Level</span><span style="font-weight:700; color:#C68642;">50% Half Sweet</span>
          </div>
        </div>
        <div class="btn" style="background:#20120B; color:#FFFFFF; margin-top:auto;">Add to Bag • PKR 520</div>
      </div>
    </div>

    <!-- 3. CART & PICKUP -->
    <div class="phone" style="background:#FAF6F0;">
      <div class="p-status" style="color:#20120B;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-weight:800; font-size:6px; color:#20120B;">Checkout</div>
        <!-- Mode Switcher -->
        <div style="background:#EAE0D6; border-radius:4px; padding:0.8mm; display:flex;">
          <div style="flex:1; background:#20120B; color:#FFFFFF; text-align:center; border-radius:3px; padding:1mm; font-weight:800; font-size:4px;">Pickup (15m)</div>
          <div style="flex:1; text-align:center; padding:1mm; font-weight:700; font-size:4px; color:#6E5647;">Dine-In Table</div>
          <div style="flex:1; text-align:center; padding:1mm; font-weight:700; font-size:4px; color:#6E5647;">Delivery</div>
        </div>
        <!-- Order Items -->
        <div class="card" style="background:#FFFFFF; border:0.5px solid #EAE0D6;">
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Caramel Macchiato</span><span>PKR 520</span>
          </div>
          <div style="font-size:3.6px; color:#8C7667;">Regular • Oat Milk • 50% Sugar</div>
          <div style="border-top:0.5px solid #EEE; margin:1mm 0;"></div>
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Butter Croissant</span><span>PKR 250</span>
          </div>
        </div>
        <!-- Tip -->
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-size:3.8px; color:#8C7667;">Barista Tip:</span>
          <div style="display:flex; gap:0.8mm;">
            <span class="badge" style="background:#EDE3D8; color:#3E291C;">PKR 50</span>
            <span class="badge" style="background:#C68642; color:#FFFFFF;">PKR 100</span>
          </div>
        </div>
        <!-- Total -->
        <div style="background:#FFFFFF; padding:1.5mm; border-radius:3px; border:0.5px solid #EAE0D6; margin-top:auto;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:5px;">
            <span>Total Payable</span><span style="color:#C68642;">PKR 870</span>
          </div>
          <div class="btn" style="background:#20120B; color:#FFFFFF; margin-top:1mm;">Pay with Coffee Wallet</div>
        </div>
      </div>
    </div>

    <!-- 4. BREW TRACKER -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#20120B;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body" style="text-align:center;">
        <span class="badge" style="background:#EBF3EE; color:#2D6A4F; font-size:4.5px; align-self:center;">ORDER #48 • IN PREPARATION</span>
        <div style="width:12mm; height:12mm; background:#FAF6F0; border-radius:50%; margin:1.5mm auto; display:flex; align-items:center; justify-content:center; font-size:9px;">☕</div>
        <div style="font-weight:800; font-size:6px; color:#20120B;">Grinding & Pulling Shots</div>
        <div style="font-size:4px; color:#8C7667; margin-top:0.5mm;">Barista Ali is crafting your drink</div>
        <!-- Stepper -->
        <div style="display:flex; justify-content:center; gap:1mm; margin:2mm 0;">
          <div style="width:5mm; height:1.2mm; background:#2D6A4F; border-radius:1mm;"></div>
          <div style="width:5mm; height:1.2mm; background:#2D6A4F; border-radius:1mm;"></div>
          <div style="width:5mm; height:1.2mm; background:#EAE0D6; border-radius:1mm;"></div>
        </div>
        <!-- QR Pick Code -->
        <div style="background:#FAF6F0; border:1px dashed #C68642; border-radius:4px; padding:2mm; margin:1mm 0;">
          <div style="width:11mm; height:11mm; background:#20120B; margin:0 auto; display:flex; align-items:center; justify-content:center; color:#FFF; font-size:5px;">[ QR ]</div>
          <div style="font-weight:800; font-size:5px; color:#20120B; margin-top:1mm;">SCAN AT COUNTER</div>
          <div style="font-size:3.5px; color:#8C7667;">Ready in ~6 minutes</div>
        </div>
        <div class="btn" style="background:#EDE3D8; color:#3E291C; font-size:4px;">View Full Receipt</div>
      </div>
    </div>

    <!-- 5. BARISTA KDS -->
    <div class="phone" style="background:#F2EBE3;">
      <div class="p-status" style="color:#20120B;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:800; font-size:5.5px; color:#20120B;">BARISTA KDS</span>
          <span class="badge" style="background:#2D6A4F; color:#FFFFFF;">4 QUEUED</span>
        </div>
        <!-- Ticket 1 -->
        <div class="card" style="background:#FFFFFF; border-left:2.5px solid #C68642; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:4.8px;">
            <span>#48 • Hamza</span><span style="color:#C68642;">Pickup (2m)</span>
          </div>
          <div style="font-weight:700; font-size:4.2px; margin-top:0.8mm;">1× Iced Caramel Macchiato</div>
          <div style="font-size:3.5px; color:#8C7667;">• Reg • Oat Milk • 50% Sugar</div>
          <div style="font-weight:700; font-size:4.2px;">1× Butter Croissant (Warmed)</div>
          <div class="btn" style="background:#2D6A4F; color:#FFFFFF; margin-top:1mm; padding:0.8mm 1mm; font-size:3.8px;">Mark Ready ➔</div>
        </div>
        <!-- Ticket 2 -->
        <div class="card" style="background:#FFFFFF; border-left:2.5px solid #20120B; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:4.8px;">
            <span>#49 • Table 3</span><span style="color:#8C7667;">Dine-In</span>
          </div>
          <div style="font-weight:700; font-size:4.2px; margin-top:0.8mm;">2× Flat White (Dairy)</div>
          <div class="btn" style="background:#EDE3D8; color:#3E291C; margin-top:1mm; padding:0.8mm 1mm; font-size:3.8px;">Start Brewing</div>
        </div>
      </div>
      <div class="p-nav" style="background:#20120B; color:#FFFFFF;"><div class="p-nav-item active" style="color:#C68642;"><span>📋</span>Orders</div><div class="p-nav-item"><span>📦</span>Stock</div><div class="p-nav-item"><span>📊</span>Stats</div></div>
    </div>

  </div>

  <div class="page-footer">
    <span>Theme 1: Velvet Espresso · End-to-End Screen Suite</span>
    <span>Page 2 of 6</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 3: THEME 2 DETAIL (MATCHA & OAT)
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="header-left">
      <h1>THEME 2 · MATCHA & OAT (MINIMALIST CAFE)</h1>
      <p>Clean Tokyo & Scandinavian organic tea & pour-over bar. Forest sage, calming oat creams, and generous breathing room.</p>
    </div>
    <div class="header-tag">Zen Organic Vibe</div>
  </div>

  <div class="theme-spec">
    <div class="theme-title-area">
      <h2>Matcha & Oat Brand Tokens</h2>
      <p><b>Mood:</b> Calming, modern, wholesome, conscious living.<br/>
         <b>Shapes:</b> Minimal pill chips, fine 0.5px slate borders, high legibility.<br/>
         <b>Best for:</b> Ceremonial matcha cafes, pour-over specialty bars, gluten-free vegan bakeries.</p>
    </div>
    <div class="swatches">
      <div class="swatch"><div class="swatch-color" style="background:#284B3D"></div><span class="swatch-name">Matcha</span><span class="swatch-hex">#284B3D</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#5C7C6E"></div><span class="swatch-name">Sage</span><span class="swatch-hex">#5C7C6E</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#EADBCE"></div><span class="swatch-name">Oat</span><span class="swatch-hex">#EADBCE</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#F7F9F8"></div><span class="swatch-name">Surface</span><span class="swatch-hex">#F7F9F8</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#242A27"></div><span class="swatch-name">Slate</span><span class="swatch-hex">#242A27</span></div>
    </div>
  </div>

  <div class="screen-labels">
    <div class="screen-label">1. Home Screen</div>
    <div class="screen-label">2. Customizer</div>
    <div class="screen-label">3. Cart & Pickup</div>
    <div class="screen-label">4. Brew Tracker</div>
    <div class="screen-label">5. Barista KDS</div>
  </div>

  <div class="phone-row">
    <!-- Home -->
    <div class="phone" style="background:#F7F9F8;">
      <div class="p-status" style="color:#284B3D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div><div style="font-size:3.8px; color:#5D756A;">ORGANIC BREWS</div><div style="font-size:6px; font-weight:800; color:#284B3D;">Hiba 🌿</div></div>
          <span style="font-size:4px; background:#E5EEE8; color:#284B3D; padding:1px 3px; border-radius:3px; font-weight:700;">Punch 6/8</span>
        </div>
        <div class="card" style="background:#284B3D; color:#FFFFFF;">
          <span class="badge" style="background:#5C7C6E; color:#FFFFFF;">FAVORITE CUP</span>
          <div style="font-size:5px; font-weight:700; margin-top:0.8mm;">Iced Ceremonial Matcha</div>
          <div style="font-size:3.8px; color:#C4D9CF;">Oat Milk • Uji Kyoto Harvest</div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.2mm;">
            <span style="font-size:5px; font-weight:800;">PKR 580</span>
            <span class="btn" style="background:#FFFFFF; color:#284B3D; padding:0.8mm 1.6mm; font-size:3.8px;">Reorder</span>
          </div>
        </div>
        <div style="display:flex; gap:1mm;">
          <span class="badge" style="background:#284B3D; color:#FFFFFF;">Matcha</span>
          <span class="badge" style="background:#E5EEE8; color:#284B3D;">Pour Over</span>
          <span class="badge" style="background:#E5EEE8; color:#284B3D;">Vegan</span>
        </div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #D5E2DC; display:flex; gap:1.2mm; align-items:center;">
          <div style="width:6mm; height:6mm; background:#EBF2ED; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:5px;">🍵</div>
          <div style="flex:1;">
            <div style="font-weight:700; font-size:4.5px; color:#284B3D;">Matcha Cloud Cold Brew</div>
            <div style="font-size:3.5px; color:#5D756A;">Cascara syrup foam</div>
            <div style="font-weight:800; font-size:4.2px; color:#284B3D;">PKR 540</div>
          </div>
          <span style="background:#284B3D; color:#FFFFFF; border-radius:50%; width:3.5mm; height:3.5mm; display:flex; align-items:center; justify-content:center; font-size:3.8px;">+</span>
        </div>
      </div>
      <div class="p-nav"><div class="p-nav-item active" style="color:#284B3D;"><span>🍵</span>Home</div><div class="p-nav-item"><span>📖</span>Menu</div><div class="p-nav-item"><span>🎟️</span>Pass</div><div class="p-nav-item"><span>👤</span>Profile</div></div>
    </div>

    <!-- Customizer -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#284B3D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-size:4.5px; font-weight:700; color:#5D756A;">‹ BACK</div>
        <div style="text-align:center;">
          <div style="width:14mm; height:14mm; background:#EDF4F0; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:10px;">🍵</div>
          <div style="font-weight:800; font-size:6px; color:#284B3D; margin-top:1mm;">Yuzu Matcha Tonic</div>
          <div style="font-size:3.8px; color:#5D756A;">Japanese citrus with sparkling soda</div>
        </div>
        <div>
          <div style="font-size:4px; font-weight:700; color:#284B3D; margin-bottom:0.5mm;">SERVING SIZE</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#E5EEE8; color:#284B3D; flex:1; text-align:center;">Standard (12oz)</span>
            <span class="badge" style="background:#284B3D; color:#FFFFFF; flex:1; text-align:center;">Grande (16oz)</span>
          </div>
        </div>
        <div>
          <div style="font-size:4px; font-weight:700; color:#284B3D; margin-bottom:0.5mm;">SWEETENER</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#284B3D; color:#FFFFFF;">Raw Agave</span>
            <span class="badge" style="background:#E5EEE8; color:#284B3D;">No Sugar</span>
          </div>
        </div>
        <div class="btn" style="background:#284B3D; color:#FFFFFF; margin-top:auto;">Add to Cart • PKR 590</div>
      </div>
    </div>

    <!-- Cart -->
    <div class="phone" style="background:#F7F9F8;">
      <div class="p-status" style="color:#284B3D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-weight:800; font-size:6px; color:#284B3D;">Review Order</div>
        <div style="background:#E2EDE6; border-radius:4px; padding:0.8mm; display:flex;">
          <div style="flex:1; background:#284B3D; color:#FFFFFF; text-align:center; border-radius:3px; padding:1mm; font-weight:800; font-size:4px;">Counter Pickup</div>
          <div style="flex:1; text-align:center; padding:1mm; font-weight:700; font-size:4px; color:#4B6458;">Table Scan</div>
        </div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #D5E2DC;">
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Yuzu Matcha Tonic</span><span>PKR 590</span>
          </div>
          <div style="font-size:3.6px; color:#5D756A;">Grande • Agave Sweetened</div>
          <div style="border-top:0.5px solid #EEE; margin:1mm 0;"></div>
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Vegan Matcha Cookie</span><span>PKR 220</span>
          </div>
        </div>
        <div style="background:#FFFFFF; padding:1.5mm; border-radius:3px; border:0.5px solid #D5E2DC; margin-top:auto;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:5px;">
            <span>Total Payable</span><span style="color:#284B3D;">PKR 810</span>
          </div>
          <div class="btn" style="background:#284B3D; color:#FFFFFF; margin-top:1mm;">Confirm & Pay</div>
        </div>
      </div>
    </div>

    <!-- Tracker -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#284B3D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body" style="text-align:center;">
        <span class="badge" style="background:#E5EEE8; color:#284B3D; font-size:4.5px; align-self:center;">READY FOR PICKUP</span>
        <div style="width:12mm; height:12mm; background:#F2F7F4; border-radius:50%; margin:1.5mm auto; display:flex; align-items:center; justify-content:center; font-size:9px;">🍵</div>
        <div style="font-weight:800; font-size:6px; color:#284B3D;">Your Drink is Ready!</div>
        <div style="font-size:4px; color:#5D756A; margin-top:0.5mm;">Waiting at Counter Pickup Bar A</div>
        <div style="background:#F7F9F8; border:1px dashed #284B3D; border-radius:4px; padding:2mm; margin:1.5mm 0;">
          <div style="font-size:7px; font-weight:800; color:#284B3D;">#52</div>
          <div style="font-size:4px; color:#5D756A;">Show this number to Barista</div>
        </div>
        <div class="btn" style="background:#284B3D; color:#FFFFFF; font-size:4px;">I Have Collected</div>
      </div>
    </div>

    <!-- KDS -->
    <div class="phone" style="background:#EDF3F0;">
      <div class="p-status" style="color:#284B3D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:800; font-size:5.5px; color:#284B3D;">BARISTA TICKETS</span>
          <span class="badge" style="background:#284B3D; color:#FFFFFF;">LIVE</span>
        </div>
        <div class="card" style="background:#FFFFFF; border-left:2.5px solid #284B3D; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:4.8px;">
            <span>#52 • Hiba</span><span style="color:#284B3D;">Pickup (Ready)</span>
          </div>
          <div style="font-weight:700; font-size:4.2px; margin-top:0.8mm;">1× Yuzu Matcha Tonic</div>
          <div style="font-size:3.5px; color:#5D756A;">• Agave • Grande (16oz)</div>
          <div class="btn" style="background:#E5EEE8; color:#284B3D; margin-top:1mm; padding:0.8mm 1mm; font-size:3.8px;">Completed ✓</div>
        </div>
      </div>
      <div class="p-nav" style="background:#284B3D; color:#FFFFFF;"><div class="p-nav-item active"><span>📋</span>Active</div><div class="p-nav-item"><span>🍵</span>Inventory</div></div>
    </div>
  </div>

  <div class="page-footer">
    <span>Theme 2: Matcha & Oat · End-to-End Screen Suite</span>
    <span>Page 3 of 6</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 4: THEME 3 DETAIL (CARAMEL ROAST)
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="header-left">
      <h1>THEME 3 · CARAMEL ROAST (WARM BAKERY CAFE)</h1>
      <p>Cozy neighborhood bakery and espresso roastery. Warm hazelnut, golden butter, and comforting pastry aesthetics.</p>
    </div>
    <div class="header-tag">Cozy Bakery Vibe</div>
  </div>

  <div class="theme-spec">
    <div class="theme-title-area">
      <h2>Caramel Roast Brand Tokens</h2>
      <p><b>Mood:</b> Welcoming, comforting, appetizing, sweet aroma.<br/>
         <b>Shapes:</b> 20px generous card curves, peach-tinted surfaces, amber primary CTAs.<br/>
         <b>Best for:</b> Cafes with strong food/bakery offerings, breakfast crowds, and families.</p>
    </div>
    <div class="swatches">
      <div class="swatch"><div class="swatch-color" style="background:#4E2C1D"></div><span class="swatch-name">Hazelnut</span><span class="swatch-hex">#4E2C1D</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#D9822B"></div><span class="swatch-name">Caramel</span><span class="swatch-hex">#D9822B</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#BF4E30"></div><span class="swatch-name">Terracotta</span><span class="swatch-hex">#BF4E30</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#FFF8EE"></div><span class="swatch-name">Butter</span><span class="swatch-hex">#FFF8EE</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#2E7D32"></div><span class="swatch-name">Done</span><span class="swatch-hex">#2E7D32</span></div>
    </div>
  </div>

  <div class="screen-labels">
    <div class="screen-label">1. Home Screen</div>
    <div class="screen-label">2. Customizer</div>
    <div class="screen-label">3. Cart & Pickup</div>
    <div class="screen-label">4. Brew Tracker</div>
    <div class="screen-label">5. Barista KDS</div>
  </div>

  <div class="phone-row">
    <!-- 1. Home -->
    <div class="phone" style="background:#FFF9F2;">
      <div class="p-status" style="color:#4E2C1D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div><div style="font-size:3.8px; color:#8C624D;">WARM BAKERY</div><div style="font-size:6px; font-weight:800; color:#4E2C1D;">Fatima 🥐</div></div>
          <span style="font-size:4px; background:#FFEAD2; color:#D9822B; padding:1px 3px; border-radius:3px; font-weight:700;">Club Member</span>
        </div>
        <div class="card" style="background:#FFEED9; border:1px solid #FCD4A5; color:#4E2C1D;">
          <span class="badge" style="background:#D9822B; color:#FFFFFF;">BREAKFAST DEALS</span>
          <div style="font-size:5px; font-weight:700; margin-top:0.8mm;">Hazelnut Cappuccino + Bagel</div>
          <div style="font-size:3.8px; color:#8C624D;">Cream cheese toasted bagel included</div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.2mm;">
            <span style="font-size:5px; font-weight:800; color:#D9822B;">PKR 690</span>
            <span class="btn" style="background:#4E2C1D; color:#FFFFFF; padding:0.8mm 1.6mm; font-size:3.8px;">Add</span>
          </div>
        </div>
        <div style="display:flex; gap:1mm;">
          <span class="badge" style="background:#D9822B; color:#FFFFFF;">Bakery</span>
          <span class="badge" style="background:#FFE4C9; color:#4E2C1D;">Coffee</span>
          <span class="badge" style="background:#FFE4C9; color:#4E2C1D;">Brunch</span>
        </div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #FCD4A5; display:flex; gap:1.2mm; align-items:center;">
          <div style="width:6mm; height:6mm; background:#FFF1E0; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:5px;">🥐</div>
          <div style="flex:1;">
            <div style="font-weight:700; font-size:4.5px; color:#4E2C1D;">Cinnamon Roll</div>
            <div style="font-size:3.5px; color:#8C624D;">Cream cheese glaze</div>
            <div style="font-weight:800; font-size:4.2px; color:#D9822B;">PKR 340</div>
          </div>
          <span style="background:#D9822B; color:#FFFFFF; border-radius:50%; width:3.5mm; height:3.5mm; display:flex; align-items:center; justify-content:center; font-size:3.8px;">+</span>
        </div>
      </div>
      <div class="p-nav"><div class="p-nav-item active" style="color:#D9822B;"><span>🥐</span>Home</div><div class="p-nav-item"><span>📖</span>Bakery</div><div class="p-nav-item"><span>🎁</span>Deals</div><div class="p-nav-item"><span>👤</span>Account</div></div>
    </div>

    <!-- 2. Customizer -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#4E2C1D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-size:4.5px; font-weight:700; color:#8C624D;">‹ BACK</div>
        <div style="text-align:center;">
          <div style="width:14mm; height:14mm; background:#FFF1E0; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:10px;">☕</div>
          <div style="font-weight:800; font-size:6px; color:#4E2C1D; margin-top:1mm;">Salted Caramel Latte</div>
          <div style="font-size:3.8px; color:#8C624D;">Himalayan pink salt with burnt caramel</div>
        </div>
        <div>
          <div style="font-size:4px; font-weight:700; color:#4E2C1D; margin-bottom:0.5mm;">TEMPERATURE</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#D9822B; color:#FFFFFF; flex:1; text-align:center;">Hot ♨️</span>
            <span class="badge" style="background:#FFE4C9; color:#4E2C1D; flex:1; text-align:center;">Iced 🧊</span>
          </div>
        </div>
        <div>
          <div style="font-size:4px; font-weight:700; color:#4E2C1D; margin-bottom:0.5mm;">WHIPPED CREAM</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#D9822B; color:#FFFFFF;">Yes, Extra Whip</span>
            <span class="badge" style="background:#FFE4C9; color:#4E2C1D;">No Whip</span>
          </div>
        </div>
        <div class="btn" style="background:#4E2C1D; color:#FFFFFF; margin-top:auto;">Add to Box • PKR 490</div>
      </div>
    </div>

    <!-- 3. Cart -->
    <div class="phone" style="background:#FFF9F2;">
      <div class="p-status" style="color:#4E2C1D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-weight:800; font-size:6px; color:#4E2C1D;">Bakery Basket</div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #FCD4A5;">
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Salted Caramel Latte</span><span>PKR 490</span>
          </div>
          <div style="font-size:3.6px; color:#8C624D;">Hot • Extra Whip</div>
          <div style="border-top:0.5px solid #EEE; margin:1mm 0;"></div>
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Cinnamon Roll</span><span>PKR 340</span>
          </div>
        </div>
        <div style="background:#FFFFFF; padding:1.5mm; border-radius:3px; border:0.5px solid #FCD4A5; margin-top:auto;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:5px;">
            <span>Total Payable</span><span style="color:#D9822B;">PKR 830</span>
          </div>
          <div class="btn" style="background:#D9822B; color:#FFFFFF; margin-top:1mm;">Order Now</div>
        </div>
      </div>
    </div>

    <!-- 4. Tracker -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#4E2C1D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body" style="text-align:center;">
        <span class="badge" style="background:#FFF1E0; color:#D9822B; font-size:4.5px; align-self:center;">WARMING PASTRIES</span>
        <div style="width:12mm; height:12mm; background:#FFF9F2; border-radius:50%; margin:1.5mm auto; display:flex; align-items:center; justify-content:center; font-size:9px;">🥐</div>
        <div style="font-weight:800; font-size:6px; color:#4E2C1D;">Oven & Espresso Bar</div>
        <div style="font-size:4px; color:#8C624D; margin-top:0.5mm;">Your pastries are warming in the oven</div>
        <div style="background:#FFF9F2; border:1px dashed #D9822B; border-radius:4px; padding:2mm; margin:1.5mm 0;">
          <div style="font-size:7px; font-weight:800; color:#D9822B;">ORDER #61</div>
          <div style="font-size:4px; color:#8C624D;">Ready in ~4 mins</div>
        </div>
      </div>
    </div>

    <!-- 5. KDS -->
    <div class="phone" style="background:#FCEFE1;">
      <div class="p-status" style="color:#4E2C1D;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:800; font-size:5.5px; color:#4E2C1D;">BAKERY & BAR QUEUE</span>
          <span class="badge" style="background:#D9822B; color:#FFFFFF;">ACTIVE</span>
        </div>
        <div class="card" style="background:#FFFFFF; border-left:2.5px solid #D9822B; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:4.8px;">
            <span>#61 • Fatima</span><span style="color:#D9822B;">4m ago</span>
          </div>
          <div style="font-weight:700; font-size:4.2px; margin-top:0.8mm;">1× Salted Caramel Latte (Hot)</div>
          <div style="font-weight:700; font-size:4.2px;">1× Cinnamon Roll (Warm Up)</div>
          <div class="btn" style="background:#D9822B; color:#FFFFFF; margin-top:1mm; padding:0.8mm 1mm; font-size:3.8px;">Packed & Ready</div>
        </div>
      </div>
    </div>
  </div>

  <div class="page-footer">
    <span>Theme 3: Caramel Roast · End-to-End Screen Suite</span>
    <span>Page 4 of 6</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 5: THEME 4 DETAIL (MIDNIGHT ROAST - DARK MODE)
═════════════════════════════════════════════════════════════ -->
<div class="page" style="background:#0D0907; color:#E8DFD8;">
  <div class="page-header" style="border-color:#261B14;">
    <div class="header-left">
      <h1 style="color:#FFFFFF;">THEME 4 · MIDNIGHT ROAST (DARK MODE)</h1>
      <p style="color:#A38979;">Urban craft coffee bar & late-night espresso lounge. Charcoal beans, neon amber, and high-contrast dark surfaces.</p>
    </div>
    <div class="header-tag" style="background:#261B14; color:#FF9A3C;">Dark Mode Exclusive</div>
  </div>

  <div class="theme-spec" style="background:#15100D; border-color:#2E2018;">
    <div class="theme-title-area">
      <h2 style="color:#FFFFFF;">Midnight Roast Brand Tokens</h2>
      <p style="color:#B0988A;"><b>Mood:</b> Sleek, cyber-craft, late-night focus, tech-forward.<br/>
         <b>Shapes:</b> 12px tight radii, glowing amber outlines, OLED true black backgrounds.<br/>
         <b>Best for:</b> Late-night cafes, co-working espresso bars, gaming cafe setups.</p>
    </div>
    <div class="swatches">
      <div class="swatch"><div class="swatch-color" style="background:#100D0B; border-color:#3A261C;"></div><span class="swatch-name" style="color:#E8DFD8;">Black</span><span class="swatch-hex">#100D0B</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#FF9A3C"></div><span class="swatch-name" style="color:#E8DFD8;">Amber</span><span class="swatch-hex">#FF9A3C</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#261C16"></div><span class="swatch-name" style="color:#E8DFD8;">Mocha</span><span class="swatch-hex">#261C16</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#3D2A20"></div><span class="swatch-name" style="color:#E8DFD8;">Roast</span><span class="swatch-hex">#3D2A20</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#00E676"></div><span class="swatch-name" style="color:#E8DFD8;">Online</span><span class="swatch-hex">#00E676</span></div>
    </div>
  </div>

  <div class="screen-labels">
    <div class="screen-label" style="color:#FF9A3C;">1. Home Screen</div>
    <div class="screen-label" style="color:#FF9A3C;">2. Customizer</div>
    <div class="screen-label" style="color:#FF9A3C;">3. Cart & Pickup</div>
    <div class="screen-label" style="color:#FF9A3C;">4. Brew Tracker</div>
    <div class="screen-label" style="color:#FF9A3C;">5. Barista KDS</div>
  </div>

  <div class="phone-row">
    <!-- Home -->
    <div class="phone dark-frame" style="background:#100D0B; color:#F5ECE6;">
      <div class="p-status" style="color:#F5ECE6;"><span>9:41</span><div class="p-notch" style="background:#2A1F18;"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div><div style="font-size:3.8px; color:#A38979;">NIGHT BAR</div><div style="font-size:6px; font-weight:800; color:#FFFFFF;">Zain ⚡</div></div>
          <span style="font-size:4px; background:#241812; color:#FF9A3C; padding:1px 3px; border-radius:3px; font-weight:700;">VIP Tap</span>
        </div>
        <div class="card" style="background:#1D1511; border:1px solid #FF9A3C44; color:#FFFFFF;">
          <span class="badge" style="background:#FF9A3C; color:#100D0B;">NITRO SPECIAL</span>
          <div style="font-size:5px; font-weight:700; margin-top:0.8mm;">Black Nitro Cold Brew</div>
          <div style="font-size:3.8px; color:#B0988A;">Guatemala Single Origin • Cascara Infused</div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.2mm;">
            <span style="font-size:5px; font-weight:800; color:#FF9A3C;">PKR 590</span>
            <span class="btn" style="background:#FF9A3C; color:#100D0B; padding:0.8mm 1.6mm; font-size:3.8px;">Pull Tap</span>
          </div>
        </div>
        <div style="display:flex; gap:1mm;">
          <span class="badge" style="background:#FF9A3C; color:#100D0B;">Cold Brew</span>
          <span class="badge" style="background:#261B14; color:#B0988A;">Espresso</span>
          <span class="badge" style="background:#261B14; color:#B0988A;">Aeropress</span>
        </div>
        <div class="card" style="background:#18110E; border:0.5px solid #2B1E17; display:flex; gap:1.2mm; align-items:center;">
          <div style="width:6mm; height:6mm; background:#2A1D16; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:5px;">⚡</div>
          <div style="flex:1;">
            <div style="font-weight:700; font-size:4.5px; color:#FFFFFF;">Double Ristretto</div>
            <div style="font-size:3.5px; color:#A38979;">Short dense extraction</div>
            <div style="font-weight:800; font-size:4.2px; color:#FF9A3C;">PKR 380</div>
          </div>
          <span style="background:#FF9A3C; color:#100D0B; border-radius:50%; width:3.5mm; height:3.5mm; display:flex; align-items:center; justify-content:center; font-size:3.8px;">+</span>
        </div>
      </div>
      <div class="p-nav" style="background:#150F0C; border-color:#261B15; color:#FFFFFF;"><div class="p-nav-item active" style="color:#FF9A3C;"><span>☕</span>Bar</div><div class="p-nav-item"><span>📖</span>Taps</div><div class="p-nav-item"><span>🎟️</span>Pass</div><div class="p-nav-item"><span>👤</span>Profile</div></div>
    </div>

    <!-- Customizer -->
    <div class="phone dark-frame" style="background:#140F0D; color:#FFFFFF;">
      <div class="p-status" style="color:#F5ECE6;"><span>9:41</span><div class="p-notch" style="background:#2A1F18;"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-size:4.5px; font-weight:700; color:#A38979;">‹ BACK</div>
        <div style="text-align:center;">
          <div style="width:14mm; height:14mm; background:#241812; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:10px;">⚡</div>
          <div style="font-weight:800; font-size:6px; color:#FFFFFF; margin-top:1mm;">Smoked Oak Mocha</div>
          <div style="font-size:3.8px; color:#B0988A;">Smoked sea salt, espresso & dark cocoa</div>
        </div>
        <div>
          <div style="font-size:4px; font-weight:700; color:#FF9A3C; margin-bottom:0.5mm;">SHOT COUNT</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#261B14; color:#B0988A; flex:1; text-align:center;">Standard (2)</span>
            <span class="badge" style="background:#FF9A3C; color:#100D0B; flex:1; text-align:center;">Triple (3) +80</span>
          </div>
        </div>
        <div class="btn" style="background:#FF9A3C; color:#100D0B; margin-top:auto;">Add To Order • PKR 560</div>
      </div>
    </div>

    <!-- Cart -->
    <div class="phone dark-frame" style="background:#100D0B; color:#FFFFFF;">
      <div class="p-status" style="color:#F5ECE6;"><span>9:41</span><div class="p-notch" style="background:#2A1F18;"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-weight:800; font-size:6px; color:#FFFFFF;">Bar Checkout</div>
        <div class="card" style="background:#19120F; border:1px solid #2B1E17;">
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Smoked Oak Mocha</span><span>PKR 560</span>
          </div>
          <div style="font-size:3.6px; color:#A38979;">Triple Shot • Oat Milk</div>
        </div>
        <div style="background:#19120F; padding:1.5mm; border-radius:3px; border:1px solid #2B1E17; margin-top:auto;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:5px;">
            <span>Total Payable</span><span style="color:#FF9A3C;">PKR 560</span>
          </div>
          <div class="btn" style="background:#FF9A3C; color:#100D0B; margin-top:1mm;">1-Tap Pay Wallet</div>
        </div>
      </div>
    </div>

    <!-- Tracker -->
    <div class="phone dark-frame" style="background:#100D0B; color:#FFFFFF;">
      <div class="p-status" style="color:#F5ECE6;"><span>9:41</span><div class="p-notch" style="background:#2A1F18;"></div><span>●●</span></div>
      <div class="p-body" style="text-align:center;">
        <span class="badge" style="background:#291C14; color:#FF9A3C; font-size:4.5px; align-self:center;">PULLING ESPRESSO</span>
        <div style="width:12mm; height:12mm; background:#1C1410; border-radius:50%; margin:1.5mm auto; display:flex; align-items:center; justify-content:center; font-size:9px;">⚡</div>
        <div style="font-weight:800; font-size:6px; color:#FFFFFF;">Barista Pulling Shots</div>
        <div style="font-size:4px; color:#A38979; margin-top:0.5mm;">9 Bar extraction in progress</div>
        <div style="background:#18110E; border:1px dashed #FF9A3C; border-radius:4px; padding:2mm; margin:1.5mm 0;">
          <div style="font-size:7px; font-weight:800; color:#FF9A3C;">TICKET #79</div>
          <div style="font-size:4px; color:#A38979;">Counter 1 Pickup</div>
        </div>
      </div>
    </div>

    <!-- KDS -->
    <div class="phone dark-frame" style="background:#0D0907; color:#FFFFFF;">
      <div class="p-status" style="color:#F5ECE6;"><span>9:41</span><div class="p-notch" style="background:#2A1F18;"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:800; font-size:5.5px; color:#FF9A3C;">BAR KDS LIVE</span>
          <span class="badge" style="background:#00E676; color:#000;">HOT</span>
        </div>
        <div class="card" style="background:#19120F; border-left:2.5px solid #FF9A3C; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:4.8px;">
            <span>#79 • Zain</span><span style="color:#FF9A3C;">1m ago</span>
          </div>
          <div style="font-weight:700; font-size:4.2px; margin-top:0.8mm;">1× Smoked Oak Mocha</div>
          <div style="font-size:3.5px; color:#A38979;">• Triple Shot • Oat Milk</div>
          <div class="btn" style="background:#FF9A3C; color:#100D0B; margin-top:1mm; padding:0.8mm 1mm; font-size:3.8px;">Serve at Counter</div>
        </div>
      </div>
    </div>
  </div>

  <div class="page-footer" style="border-color:#261B14; color:#7A6557;">
    <span>Theme 4: Midnight Roast · Dark Mode End-to-End Suite</span>
    <span>Page 5 of 6</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 6: THEME 5 DETAIL (BERRY FRAPPE & POP)
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="header-left">
      <h1>THEME 5 · BERRY FRAPPE (MODERN POP CAFE)</h1>
      <p>Trendy, vibrant dessert & iced frappe lounge. Berry plum, rose foam, fruit tarts, and colorful Gen-Z aesthetics.</p>
    </div>
    <div class="header-tag">Vibrant Pop Vibe</div>
  </div>

  <div class="theme-spec">
    <div class="theme-title-area">
      <h2>Berry Frappe Brand Tokens</h2>
      <p><b>Mood:</b> Fun, energetic, youthful, instagrammable treats.<br/>
         <b>Shapes:</b> Playful squircle badges, bright berry accents, light pink card fills.<br/>
         <b>Best for:</b> Dessert cafes, bubble tea & frappe spots, trendy bakery bistros.</p>
    </div>
    <div class="swatches">
      <div class="swatch"><div class="swatch-color" style="background:#6D214F"></div><span class="swatch-name">Plum</span><span class="swatch-hex">#6D214F</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#E84393"></div><span class="swatch-name">Berry</span><span class="swatch-hex">#E84393</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#FDE8F1"></div><span class="swatch-name">Rose</span><span class="swatch-hex">#FDE8F1</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#FFF7FA"></div><span class="swatch-name">Cream</span><span class="swatch-hex">#FFF7FA</span></div>
      <div class="swatch"><div class="swatch-color" style="background:#00B894"></div><span class="swatch-name">Fresh</span><span class="swatch-hex">#00B894</span></div>
    </div>
  </div>

  <div class="screen-labels">
    <div class="screen-label">1. Home Screen</div>
    <div class="screen-label">2. Customizer</div>
    <div class="screen-label">3. Cart & Pickup</div>
    <div class="screen-label">4. Brew Tracker</div>
    <div class="screen-label">5. Barista KDS</div>
  </div>

  <div class="phone-row">
    <!-- Home -->
    <div class="phone" style="background:#FFF7FA;">
      <div class="p-status" style="color:#6D214F;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div><div style="font-size:3.8px; color:#A8587C;">SWEET MORNING</div><div style="font-size:6px; font-weight:800; color:#6D214F;">Ayesha 🍓</div></div>
          <span style="font-size:4px; background:#FDE8F1; color:#E84393; padding:1px 3px; border-radius:3px; font-weight:700;">VIP Points 480</span>
        </div>
        <div class="card" style="background:#FDE8F1; border:1px solid #F9BED8; color:#6D214F;">
          <span class="badge" style="background:#E84393; color:#FFFFFF;">LIMITED EDITION</span>
          <div style="font-size:5px; font-weight:700; margin-top:0.8mm;">Strawberry Cheesecake Frappe</div>
          <div style="font-size:3.8px; color:#A8587C;">Graham cracker crumb + strawberry drizzle</div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.2mm;">
            <span style="font-size:5px; font-weight:800; color:#E84393;">PKR 640</span>
            <span class="btn" style="background:#6D214F; color:#FFFFFF; padding:0.8mm 1.6mm; font-size:3.8px;">Try Now</span>
          </div>
        </div>
        <div style="display:flex; gap:1mm;">
          <span class="badge" style="background:#E84393; color:#FFFFFF;">Frappes</span>
          <span class="badge" style="background:#F9DCE8; color:#6D214F;">Iced Tea</span>
          <span class="badge" style="background:#F9DCE8; color:#6D214F;">Cakes</span>
        </div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #F9BED8; display:flex; gap:1.2mm; align-items:center;">
          <div style="width:6mm; height:6mm; background:#FDECF4; border-radius:3px; display:flex; align-items:center; justify-content:center; font-size:5px;">🍓</div>
          <div style="flex:1;">
            <div style="font-weight:700; font-size:4.5px; color:#6D214F;">Pink Lotus Macaron</div>
            <div style="font-size:3.5px; color:#A8587C;">Almond flour & raspberry</div>
            <div style="font-weight:800; font-size:4.2px; color:#E84393;">PKR 280</div>
          </div>
          <span style="background:#E84393; color:#FFFFFF; border-radius:50%; width:3.5mm; height:3.5mm; display:flex; align-items:center; justify-content:center; font-size:3.8px;">+</span>
        </div>
      </div>
      <div class="p-nav"><div class="p-nav-item active" style="color:#E84393;"><span>🍓</span>Home</div><div class="p-nav-item"><span>📖</span>Sweets</div><div class="p-nav-item"><span>✨</span>Rewards</div><div class="p-nav-item"><span>👤</span>Profile</div></div>
    </div>

    <!-- Customizer -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#6D214F;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-size:4.5px; font-weight:700; color:#A8587C;">‹ BACK</div>
        <div style="text-align:center;">
          <div style="width:14mm; height:14mm; background:#FDE8F1; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:10px;">🍓</div>
          <div style="font-weight:800; font-size:6px; color:#6D214F; margin-top:1mm;">Berry Cloud Frappe</div>
          <div style="font-size:3.8px; color:#A8587C;">Blended ice, strawberries & whipped cream</div>
        </div>
        <div>
          <div style="font-size:4px; font-weight:700; color:#6D214F; margin-bottom:0.5mm;">TOPPINGS</div>
          <div style="display:flex; gap:1mm;">
            <span class="badge" style="background:#E84393; color:#FFFFFF;">Boba Pearls</span>
            <span class="badge" style="background:#FDE8F1; color:#6D214F;">Rainbow Sprinkles</span>
          </div>
        </div>
        <div class="btn" style="background:#E84393; color:#FFFFFF; margin-top:auto;">Add to Bag • PKR 640</div>
      </div>
    </div>

    <!-- Cart -->
    <div class="phone" style="background:#FFF7FA;">
      <div class="p-status" style="color:#6D214F;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="font-weight:800; font-size:6px; color:#6D214F;">Your Treats</div>
        <div class="card" style="background:#FFFFFF; border:0.5px solid #F9BED8;">
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:4.5px;">
            <span>1× Berry Cloud Frappe</span><span>PKR 640</span>
          </div>
          <div style="font-size:3.6px; color:#A8587C;">Boba Pearls • Extra Whipped</div>
        </div>
        <div style="background:#FFFFFF; padding:1.5mm; border-radius:3px; border:0.5px solid #F9BED8; margin-top:auto;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:5px;">
            <span>Total Payable</span><span style="color:#E84393;">PKR 640</span>
          </div>
          <div class="btn" style="background:#E84393; color:#FFFFFF; margin-top:1mm;">Place Order</div>
        </div>
      </div>
    </div>

    <!-- Tracker -->
    <div class="phone" style="background:#FFFFFF;">
      <div class="p-status" style="color:#6D214F;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body" style="text-align:center;">
        <span class="badge" style="background:#FDE8F1; color:#E84393; font-size:4.5px; align-self:center;">BLENDING FRAPPE</span>
        <div style="width:12mm; height:12mm; background:#FFF7FA; border-radius:50%; margin:1.5mm auto; display:flex; align-items:center; justify-content:center; font-size:9px;">🍓</div>
        <div style="font-weight:800; font-size:6px; color:#6D214F;">Whipping & Blending</div>
        <div style="font-size:4px; color:#A8587C; margin-top:0.5mm;">Topped with sweet strawberry glaze</div>
        <div style="background:#FFF7FA; border:1px dashed #E84393; border-radius:4px; padding:2mm; margin:1.5mm 0;">
          <div style="font-size:7px; font-weight:800; color:#E84393;">TICKET #94</div>
          <div style="font-size:4px; color:#A8587C;">Ready in ~3 minutes</div>
        </div>
      </div>
    </div>

    <!-- KDS -->
    <div class="phone" style="background:#FCEBF2;">
      <div class="p-status" style="color:#6D214F;"><span>9:41</span><div class="p-notch"></div><span>●●</span></div>
      <div class="p-body">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:800; font-size:5.5px; color:#6D214F;">FRAPPE BAR KDS</span>
          <span class="badge" style="background:#E84393; color:#FFFFFF;">ACTIVE</span>
        </div>
        <div class="card" style="background:#FFFFFF; border-left:2.5px solid #E84393; border-radius:3px;">
          <div style="display:flex; justify-content:space-between; font-weight:800; font-size:4.8px;">
            <span>#94 • Ayesha</span><span style="color:#E84393;">Pickup</span>
          </div>
          <div style="font-weight:700; font-size:4.2px; margin-top:0.8mm;">1× Berry Cloud Frappe</div>
          <div style="font-size:3.5px; color:#A8587C;">• Boba Pearls • Whip</div>
          <div class="btn" style="background:#E84393; color:#FFFFFF; margin-top:1mm; padding:0.8mm 1mm; font-size:3.8px;">Ready at Counter</div>
        </div>
      </div>
    </div>
  </div>

  <div class="page-footer">
    <span>Theme 5: Berry Frappe · End-to-End Screen Suite</span>
    <span>Page 6 of 6</span>
  </div>
</div>

</body>
</html>
"""

def generate_pdf():
    html_file = os.path.abspath("docs/coffee-shop-mobile-ui-themes.html")
    pdf_file_ecom = os.path.abspath("docs/coffee-shop-mobile-ui-themes.pdf")
    pdf_file_coffee = os.path.abspath(r"F:\samad\cofee-shope\docs\coffee-shop-mobile-ui-themes.pdf")
    pdf_file_brain = os.path.abspath(r"C:\Users\THINKBOOK\.gemini\antigravity\brain\fd536638-a1fb-49f9-a253-9b4930fbc30d\coffee-shop-mobile-ui-themes.pdf")

    with open(html_file, "w", encoding="utf-8") as f:
        f.write(HTML_CONTENT)

    chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    cmd = [
        chrome_path,
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        f"--print-to-pdf={pdf_file_ecom}",
        f"file:///{html_file.replace(os.sep, '/')}"
    ]

    print("Running headless Chrome print-to-pdf...")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print("Chrome error:", res.stderr)
        return False

    print("Created:", pdf_file_ecom)
    os.makedirs(os.path.dirname(pdf_file_coffee), exist_ok=True)
    shutil.copyfile(pdf_file_ecom, pdf_file_coffee)
    print("Copied to:", pdf_file_coffee)
    os.makedirs(os.path.dirname(pdf_file_brain), exist_ok=True)
    shutil.copyfile(pdf_file_ecom, pdf_file_brain)
    print("Copied to:", pdf_file_brain)
    return True

if __name__ == "__main__":
    generate_pdf()
