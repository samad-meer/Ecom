import os
import subprocess
import shutil

HTML_CONTENT = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Next-Gen Coffee Shop Mobile UI & Design System</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400;1,600&family=Outfit:wght@400;500;600;700;800;900&family=Space+Grotesk:wght@500;700&display=swap');

  @page {
    size: 297mm 210mm; /* A4 Landscape */
    margin: 0;
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    -webkit-font-smoothing: antialiased;
  }

  body {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
    color: #1A130E;
    background: #0E0A08;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .page {
    width: 297mm;
    height: 210mm;
    page-break-after: always;
    position: relative;
    padding: 12mm 14mm 10mm 14mm;
    overflow: hidden;
    background: #FAF7F2;
    display: flex;
    flex-direction: column;
  }

  .page.dark-canvas {
    background: #110C09;
    color: #F5EBE1;
  }

  /* ─────────────────────────────────────────────────────────────
     HEADER & FOOTER
  ───────────────────────────────────────────────────────────── */
  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    border-bottom: 1px solid rgba(0,0,0,0.08);
    padding-bottom: 7px;
    margin-bottom: 9px;
  }
  .dark-canvas .top-bar {
    border-color: rgba(255,255,255,0.1);
  }
  .brand-title {
    font-family: 'Outfit', sans-serif;
    font-size: 16px;
    font-weight: 900;
    letter-spacing: -0.3px;
    color: #1A130E;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .dark-canvas .brand-title {
    color: #FFFFFF;
  }
  .brand-pill {
    font-size: 7.5px;
    font-weight: 800;
    background: #E8DCCF;
    color: #654B38;
    padding: 2px 7px;
    border-radius: 20px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .dark-canvas .brand-pill {
    background: #2E1F16;
    color: #E29B58;
  }
  .top-subtitle {
    font-size: 8.5px;
    color: #8C7667;
    font-weight: 500;
  }
  .dark-canvas .top-subtitle {
    color: #A38C7D;
  }
  .meta-tag {
    font-family: 'Space Grotesk', monospace;
    font-size: 7.5px;
    color: #A89587;
    font-weight: 600;
  }

  .footer-bar {
    margin-top: auto;
    border-top: 1px solid rgba(0,0,0,0.08);
    padding-top: 5px;
    display: flex;
    justify-content: space-between;
    font-size: 7.5px;
    color: #9C897C;
  }
  .dark-canvas .footer-bar {
    border-color: rgba(255,255,255,0.08);
    color: #7E6B5E;
  }

  /* ─────────────────────────────────────────────────────────────
     HIGH-FIDELITY SMARTPHONE FRAME (iPhone 16 Pro Style)
  ───────────────────────────────────────────────────────────── */
  .phone-chassis {
    width: 63mm;
    height: 133mm;
    border-radius: 28px;
    background: #FFFFFF;
    position: relative;
    box-shadow: 0 16px 36px -8px rgba(34, 21, 14, 0.18), 0 0 0 2.5px #201712, 0 0 0 4.5px #D8C8BB;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    font-size: 5.5px;
    flex-shrink: 0;
  }
  .dark-canvas .phone-chassis {
    box-shadow: 0 16px 40px -8px rgba(0, 0, 0, 0.6), 0 0 0 2.5px #3A2A20, 0 0 0 4.5px #1E1510;
  }
  .phone-chassis.dark-theme {
    background: #120D0A;
    color: #F8EFE9;
    box-shadow: 0 16px 40px -8px rgba(0, 0, 0, 0.5), 0 0 0 2.5px #38271C, 0 0 0 4.5px #241913;
  }

  /* Dynamic Island Header */
  .status-row {
    height: 6.5mm;
    padding: 0 4mm;
    display: flex;
    justify-content: space-between;
    align-items: center;
    position: relative;
    z-index: 10;
  }
  .status-time {
    font-weight: 800;
    font-size: 5.2px;
    letter-spacing: -0.1px;
  }
  .island {
    width: 14mm;
    height: 3.2mm;
    background: #000000;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 1.5mm;
    box-shadow: 0 1px 4px rgba(0,0,0,0.3);
  }
  .island-cam {
    width: 1.5mm;
    height: 1.5mm;
    border-radius: 50%;
    background: #1A1A2E;
  }
  .island-pill {
    width: 4mm;
    height: 1.2mm;
    background: #C4833D;
    border-radius: 3px;
  }
  .status-icons {
    display: flex;
    align-items: center;
    gap: 1.5px;
    font-size: 4.8px;
    font-weight: 700;
  }

  /* Screen Canvas Body */
  .screen-content {
    flex: 1;
    overflow: hidden;
    padding: 2.8mm 3.2mm;
    display: flex;
    flex-direction: column;
    gap: 2.4mm;
    position: relative;
  }

  /* Floating Bottom Navigation Pill */
  .floating-nav {
    position: absolute;
    bottom: 2.5mm;
    left: 4mm;
    right: 4mm;
    height: 7.2mm;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    box-shadow: 0 6px 16px rgba(34, 21, 14, 0.12), 0 0 0 0.5px rgba(0,0,0,0.06);
    display: flex;
    justify-content: space-around;
    align-items: center;
    padding: 0 3mm;
    z-index: 20;
  }
  .dark-theme .floating-nav {
    background: rgba(26, 18, 14, 0.88);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5), 0 0 0 0.5px rgba(255,255,255,0.08);
  }
  .nav-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6px;
    font-size: 4px;
    font-weight: 700;
    color: #8C786B;
    position: relative;
  }
  .nav-btn.active {
    color: #1A130E;
    font-weight: 800;
  }
  .dark-theme .nav-btn.active {
    color: #F8EFE9;
  }
  .nav-btn.active::after {
    content: '';
    position: absolute;
    bottom: -1.2mm;
    width: 2.5mm;
    height: 0.6mm;
    border-radius: 2px;
    background: #C4833D;
  }
  .nav-icon {
    font-size: 5.5px;
  }

  /* UI Cards & Elements */
  .bento-card {
    border-radius: 7px;
    padding: 2.4mm 2.8mm;
    position: relative;
    overflow: hidden;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 1.5px;
    padding: 1px 3.5px;
    border-radius: 12px;
    font-size: 4px;
    font-weight: 700;
  }
  .cta-btn {
    border-radius: 6px;
    padding: 2mm 3mm;
    font-size: 5.2px;
    font-weight: 800;
    text-align: center;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    box-shadow: 0 4px 10px rgba(0,0,0,0.1);
  }

  /* Layout grids for screens + spec sidebar */
  .showcase-layout {
    display: grid;
    grid-template-columns: 88mm 1fr;
    gap: 10mm;
    height: calc(100% - 24mm);
    align-items: center;
  }
  .three-phones-row {
    display: flex;
    gap: 7mm;
    justify-content: flex-start;
  }

  /* Info / Spec Column on Left */
  .spec-column {
    display: flex;
    flex-direction: column;
    gap: 3.5mm;
  }
  .spec-badge {
    display: inline-block;
    padding: 2.5px 7px;
    border-radius: 4px;
    font-size: 6px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    width: fit-content;
  }
  .spec-h2 {
    font-family: 'Outfit', sans-serif;
    font-size: 21px;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.4px;
  }
  .spec-p {
    font-size: 8.5px;
    line-height: 1.45;
    color: #6C594C;
  }
  .dark-canvas .spec-p {
    color: #B5A092;
  }
  .token-box {
    background: #FFFFFF;
    border: 1px solid rgba(0,0,0,0.08);
    border-radius: 8px;
    padding: 3mm;
    display: flex;
    flex-direction: column;
    gap: 2mm;
  }
  .dark-canvas .token-box {
    background: #18120E;
    border-color: rgba(255,255,255,0.08);
  }
  .token-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 2mm;
  }
  .token-swatch {
    display: flex;
    flex-direction: column;
    gap: 1.5px;
    font-size: 5px;
  }
  .swatch-box {
    height: 8mm;
    border-radius: 4px;
    box-shadow: inset 0 0 0 0.5px rgba(0,0,0,0.1);
  }
  .swatch-hex {
    font-family: 'Space Grotesk', monospace;
    font-size: 4.5px;
    font-weight: 700;
    margin-top: 1px;
  }
  .feature-list {
    display: flex;
    flex-direction: column;
    gap: 1.8mm;
  }
  .feature-item {
    display: flex;
    gap: 2.5mm;
    align-items: flex-start;
    font-size: 7.2px;
    line-height: 1.35;
  }
  .feature-bullet {
    width: 3.5mm;
    height: 3.5mm;
    border-radius: 50%;
    background: #C4833D;
    color: #FFF;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 4.5px;
    font-weight: 800;
    flex-shrink: 0;
    margin-top: 0.5px;
  }

  /* Screen label headers above phones */
  .phone-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2.5mm;
  }
  .phone-title {
    font-size: 7px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #6C594C;
  }
  .dark-canvas .phone-title {
    color: #C7B0A2;
  }
</style>
</head>
<body>

<!-- ═════════════════════════════════════════════════════════════
     PAGE 1: OVERVIEW HERO (3 FLAGSHIP THEMES SIDE-BY-SIDE)
═════════════════════════════════════════════════════════════ -->
<div class="page" style="background: radial-gradient(circle at 10% 20%, #FFFDF9 0%, #F5ECE1 100%);">
  <div class="top-bar">
    <div>
      <div class="brand-title">
        ☕ NEXT-GEN COFFEE SHOP · MOBILE DESIGN SYSTEM
        <span class="brand-pill">2026 Modern Standard</span>
      </div>
      <div class="top-subtitle">Replacing basic flat lists with Bento Grid Architecture, Interactive Tactile Drink Builders & Real-time Live Tracking.</div>
    </div>
    <div class="meta-tag">FOR F:\\SAMAD\\COFEE-SHOPE</div>
  </div>

  <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2mm; height:calc(100% - 24mm);">
    
    <!-- LEFT SUMMARY HERO -->
    <div style="width:78mm; display:flex; flex-direction:column; gap:4mm;">
      <span class="spec-badge" style="background:#20140D; color:#E5A967;">EXECUTIVE SHOWCASE</span>
      <h2 style="font-family:'Outfit'; font-size:24px; font-weight:900; line-height:1.1; color:#20140D;">
        Crafted for Speed, Indulgence & Ritual.
      </h2>
      <p style="font-size:8.8px; line-height:1.5; color:#5A473B;">
        Water delivery is a weekly utility chore. Specialty coffee is a <b>daily sensory passion</b>. 
        These mobile themes reflect modern third-wave coffee aesthetics: tactile modifier controls, glowing roast palettes, 
        and high-converting re-order flows.
      </p>

      <div style="background:#FFFFFF; border-radius:9px; padding:3.5mm; border:1px solid #E6D8C8; box-shadow:0 6px 16px rgba(0,0,0,0.04);">
        <div style="font-size:6.5px; font-weight:800; color:#8C5932; text-transform:uppercase; margin-bottom:1.5mm;">3 Flagship Theme Directions</div>
        <div style="display:flex; flex-direction:column; gap:2mm; font-size:7.5px;">
          <div><b>1. Atelier Minimalist:</b> % Arabica clean architectural luxury with oat foam.</div>
          <div><b>2. Amber Velvet (Dark):</b> Starbucks Reserve obsidian roast with copper glow.</div>
          <div><b>3. Botanical Oat:</b> Blank Street modern Copenhagen matcha & pastries.</div>
        </div>
      </div>
    </div>

    <!-- 3 SHOWCASE PHONES -->
    <div style="display:flex; gap:6.5mm;">

      <!-- PHONE 1: ATELIER ROAST (HOME) -->
      <div class="phone-col">
        <div class="phone-title">1. Atelier Minimalist (Light)</div>
        <div class="phone-chassis" style="background:#FBF8F3;">
          <div class="status-row">
            <span class="status-time" style="color:#20140D;">9:41</span>
            <div class="island"><div class="island-cam"></div><div class="island-pill"></div></div>
            <div class="status-icons" style="color:#20140D;">5G 100%</div>
          </div>
          <div class="screen-content">
            <!-- Header Row -->
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-size:4px; font-weight:800; color:#967E6F; letter-spacing:0.5px;">ATELIER CAFE • DOWNTOWN</div>
                <div style="font-size:7px; font-weight:900; color:#20140D;">Good morning, Samad ☕</div>
              </div>
              <div style="width:6.8mm; height:6.8mm; border-radius:50%; background:#20140D; color:#E5A967; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:5px;">S</div>
            </div>

            <!-- Bento Card 1: Your Usual -->
            <div class="bento-card" style="background:#20140D; color:#FFFFFF; box-shadow:0 6px 14px rgba(32,20,13,0.18);">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="chip" style="background:#C4833D; color:#FFF;">DAILY STREAK 7 🔥</span>
                <span style="font-size:4.2px; color:#D8C5B5;">Order Ahead (Ready in 8m)</span>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:2mm;">
                <div>
                  <div style="font-size:6px; font-weight:800;">Iced Caramel Oat Latte</div>
                  <div style="font-size:4px; color:#D8C5B5; margin-top:0.5mm;">Double Shot • Oat Milk • 50% Sugar</div>
                  <div style="font-size:5.5px; font-weight:900; color:#E5A967; margin-top:1.5mm;">PKR 520</div>
                </div>
                <div class="cta-btn" style="background:#C4833D; color:#FFFFFF; padding:1.2mm 2.6mm; font-size:4.8px;">1-Tap Reorder</div>
              </div>
            </div>

            <!-- Loyalty Punch Stamp Banner -->
            <div class="bento-card" style="background:#FFFFFF; border:1px solid #EAE0D6; display:flex; justify-content:space-between; align-items:center; padding:1.8mm 2.4mm;">
              <div>
                <div style="font-size:4.8px; font-weight:800; color:#20140D;">Stamp Pass: 6 of 8 Cups</div>
                <div style="font-size:3.8px; color:#8C7769;">2 more cups until FREE specialty roast!</div>
              </div>
              <div style="display:flex; gap:1.2px;">
                <div style="width:3.2mm; height:3.2mm; border-radius:50%; background:#C4833D; color:#FFF; display:flex; align-items:center; justify-content:center; font-size:3.5px;">✓</div>
                <div style="width:3.2mm; height:3.2mm; border-radius:50%; background:#C4833D; color:#FFF; display:flex; align-items:center; justify-content:center; font-size:3.5px;">✓</div>
                <div style="width:3.2mm; height:3.2mm; border-radius:50%; background:#EAE0D6;"></div>
              </div>
            </div>

            <!-- Category Pills -->
            <div style="display:flex; gap:1.4mm; overflow:hidden;">
              <span class="chip" style="background:#20140D; color:#FFF; padding:1.2px 4.5px;">☕ Espresso</span>
              <span class="chip" style="background:#EFE6DD; color:#5C4638; padding:1.2px 4.5px;">🧊 Cold Brew</span>
              <span class="chip" style="background:#EFE6DD; color:#5C4638; padding:1.2px 4.5px;">🥐 Bakery</span>
            </div>

            <!-- Product Card -->
            <div class="bento-card" style="background:#FFFFFF; border:0.5px solid #EAE0D6; display:flex; gap:2mm; align-items:center;">
              <div style="width:11mm; height:11mm; background:radial-gradient(circle, #F7ECE1 0%, #EDE1D2 100%); border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:8px;">☕</div>
              <div style="flex:1;">
                <span class="chip" style="background:#FAF2EB; color:#8C5932; font-size:3.6px; margin-bottom:0.5mm;">SINGLE ORIGIN</span>
                <div style="font-weight:800; font-size:5.2px; color:#20140D;">Spanish Cortado</div>
                <div style="font-size:3.8px; color:#8C7769;">Condensed milk & double espresso</div>
                <div style="font-weight:900; font-size:5px; color:#C4833D; margin-top:0.8mm;">PKR 460</div>
              </div>
              <div style="width:5mm; height:5mm; border-radius:50%; background:#20140D; color:#FFF; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">+</div>
            </div>
          </div>
          <!-- Floating Bottom Pill -->
          <div class="floating-nav">
            <div class="nav-btn active"><span class="nav-icon">☕</span>Home</div>
            <div class="nav-btn"><span class="nav-icon">📖</span>Menu</div>
            <div class="nav-btn"><span class="nav-icon">⭐</span>Perks</div>
            <div class="nav-btn"><span class="nav-icon">👤</span>Profile</div>
          </div>
        </div>
      </div>

      <!-- PHONE 2: AMBER VELVET (DARK MODE) -->
      <div class="phone-col">
        <div class="phone-title">2. Amber Velvet (Dark Mode)</div>
        <div class="phone-chassis dark-theme" style="background:#110C09;">
          <div class="status-row">
            <span class="status-time" style="color:#FFF;">9:41</span>
            <div class="island"><div class="island-cam"></div><div class="island-pill" style="background:#E5A059;"></div></div>
            <div class="status-icons" style="color:#FFF;">5G 100%</div>
          </div>
          <div class="screen-content">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-size:4px; font-weight:800; color:#E5A059; letter-spacing:0.8px;">RESERVE ROASTERY</div>
                <div style="font-size:7px; font-weight:900; color:#FFFFFF;">Evening Brew, Zain ⚡</div>
              </div>
              <div style="width:6.8mm; height:6.8mm; border-radius:50%; background:#E5A059; color:#110C09; display:flex; align-items:center; justify-content:center; font-weight:900; font-size:5px;">Z</div>
            </div>

            <!-- Bento Card Dark Glowing -->
            <div class="bento-card" style="background:linear-gradient(135deg, #1E1510 0%, #150E0A 100%); border:1px solid rgba(229,160,89,0.3); box-shadow:0 8px 20px rgba(0,0,0,0.6);">
              <div style="display:flex; justify-content:space-between;">
                <span class="chip" style="background:#E5A059; color:#110C09; font-weight:900;">NITRO CRAFT TAP</span>
                <span style="font-size:4.2px; color:#A89284;">Bar Stool #3</span>
              </div>
              <div style="font-size:6px; font-weight:800; color:#FFFFFF; margin-top:2mm;">Cold Cascade Nitro Stout</div>
              <div style="font-size:4px; color:#C4ADA0;">Micro-bubble nitrogen head • Cocoa finish</div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2mm;">
                <span style="font-size:5.5px; font-weight:900; color:#E5A059;">PKR 590</span>
                <span class="cta-btn" style="background:#E5A059; color:#110C09; padding:1.2mm 2.6mm; font-size:4.8px; font-weight:900;">Order Tap</span>
              </div>
            </div>

            <!-- Category Pills -->
            <div style="display:flex; gap:1.4mm;">
              <span class="chip" style="background:#E5A059; color:#110C09; padding:1.2px 4.5px;">⚡ Taps</span>
              <span class="chip" style="background:#221812; color:#C4ADA0; padding:1.2px 4.5px;">Pour Over</span>
              <span class="chip" style="background:#221812; color:#C4ADA0; padding:1.2px 4.5px;">Desserts</span>
            </div>

            <!-- Dark Item Card -->
            <div class="bento-card" style="background:#1A130E; border:0.5px solid rgba(255,255,255,0.08); display:flex; gap:2mm; align-items:center;">
              <div style="width:11mm; height:11mm; background:#291C14; border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:8px;">⚡</div>
              <div style="flex:1;">
                <div style="font-weight:800; font-size:5.2px; color:#FFFFFF;">Dark Mocha Cortado</div>
                <div style="font-size:3.8px; color:#9E8779;">70% Madagascar single-origin chocolate</div>
                <div style="font-weight:900; font-size:5px; color:#E5A059; margin-top:0.8mm;">PKR 480</div>
              </div>
              <div style="width:5mm; height:5mm; border-radius:50%; background:#E5A059; color:#110C09; display:flex; align-items:center; justify-content:center; font-weight:900; font-size:4.5px;">+</div>
            </div>
          </div>
          <div class="floating-nav">
            <div class="nav-btn active"><span class="nav-icon">⚡</span>Roast</div>
            <div class="nav-btn"><span class="nav-icon">📖</span>Taps</div>
            <div class="nav-btn"><span class="nav-icon">🎟️</span>Pass</div>
            <div class="nav-btn"><span class="nav-icon">👤</span>Profile</div>
          </div>
        </div>
      </div>

      <!-- PHONE 3: OAT & BOTANICAL (NORDIC SAGE) -->
      <div class="phone-col">
        <div class="phone-title">3. Oat & Botanical (Nordic)</div>
        <div class="phone-chassis" style="background:#F6F9F7;">
          <div class="status-row">
            <span class="status-time" style="color:#223D32;">9:41</span>
            <div class="island"><div class="island-cam"></div><div class="island-pill" style="background:#2D6A4F;"></div></div>
            <div class="status-icons" style="color:#223D32;">5G 100%</div>
          </div>
          <div class="screen-content">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-size:4px; font-weight:800; color:#5D7C6F; letter-spacing:0.5px;">COPENHAGEN BOTANICAL</div>
                <div style="font-size:7px; font-weight:900; color:#223D32;">God Morgen, Maya 🌿</div>
              </div>
              <div style="width:6.8mm; height:6.8mm; border-radius:50%; background:#223D32; color:#FFF; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:5px;">M</div>
            </div>

            <!-- Bento Card Green -->
            <div class="bento-card" style="background:#223D32; color:#FFFFFF; box-shadow:0 6px 16px rgba(34,61,50,0.18);">
              <div style="display:flex; justify-content:space-between;">
                <span class="chip" style="background:#E2EDE7; color:#223D32;">SUSTAINABLE PASS</span>
                <span style="font-size:4.2px; color:#BFD5CB;">Bring Tumbler (-PKR 50)</span>
              </div>
              <div style="font-size:6px; font-weight:800; margin-top:2mm;">Matcha Oat Cloud Latte</div>
              <div style="font-size:4px; color:#D2E2DB;">Organic Kyoto harvest • Microfoam oat</div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2mm;">
                <span style="font-size:5.5px; font-weight:900; color:#A8D5BA;">PKR 580</span>
                <span class="cta-btn" style="background:#FFFFFF; color:#223D32; padding:1.2mm 2.6mm; font-size:4.8px;">Brew Now</span>
              </div>
            </div>

            <!-- Eco Pill -->
            <div class="bento-card" style="background:#EAF3EE; border:1px solid #CFE3D8; display:flex; align-items:center; gap:2mm; padding:1.8mm 2.4mm;">
              <span style="font-size:7px;">🌱</span>
              <div>
                <div style="font-size:4.8px; font-weight:800; color:#223D32;">14 Paper Cups Saved</div>
                <div style="font-size:3.8px; color:#5A7B6D;">Keep using your tumbler for weekly bonus beans.</div>
              </div>
            </div>

            <!-- Categories -->
            <div style="display:flex; gap:1.4mm;">
              <span class="chip" style="background:#223D32; color:#FFF; padding:1.2px 4.5px;">🍵 Matcha</span>
              <span class="chip" style="background:#EAF3EE; color:#223D32; padding:1.2px 4.5px;">Pour Over</span>
              <span class="chip" style="background:#EAF3EE; color:#223D32; padding:1.2px 4.5px;">Pastries</span>
            </div>

            <!-- Product Card -->
            <div class="bento-card" style="background:#FFFFFF; border:0.5px solid #CFE3D8; display:flex; gap:2mm; align-items:center;">
              <div style="width:11mm; height:11mm; background:#EBF4F0; border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:8px;">🥐</div>
              <div style="flex:1;">
                <div style="font-weight:800; font-size:5.2px; color:#223D32;">Almond Cardamom Bun</div>
                <div style="font-size:3.8px; color:#5A7B6D;">Swedish cardamom sourdough pastry</div>
                <div style="font-weight:900; font-size:5px; color:#223D32; margin-top:0.8mm;">PKR 340</div>
              </div>
              <div style="width:5mm; height:5mm; border-radius:50%; background:#223D32; color:#FFF; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:4.5px;">+</div>
            </div>
          </div>
          <div class="floating-nav">
            <div class="nav-btn active"><span class="nav-icon">🍵</span>Botanical</div>
            <div class="nav-btn"><span class="nav-icon">📖</span>Menu</div>
            <div class="nav-btn"><span class="nav-icon">🌱</span>Eco</div>
            <div class="nav-btn"><span class="nav-icon">👤</span>Profile</div>
          </div>
        </div>
      </div>

    </div>

  </div>

  <div class="footer-bar">
    <span>Next-Gen Coffee Shop Mobile UI System · Overview</span>
    <span>Page 1 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 2: THEME 1 "ATELIER ROAST" DEEP-DIVE (3 SCREENS)
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="top-bar">
    <div>
      <div class="brand-title">
        ☕ THEME 1: ATELIER ROAST · ARCHITECTURAL MINIMALIST
        <span class="brand-pill" style="background:#C4833D; color:#FFF;">Flagship Experience</span>
      </div>
      <div class="top-subtitle">Specialty boutique coffee house inspired by % Arabica and Blue Bottle. Clean oat whites, roast charcoal & caramel gold.</div>
    </div>
    <div class="meta-tag">3-SCREEN CUSTOMER FLOW</div>
  </div>

  <div class="showcase-layout">
    
    <!-- LEFT SPEC COLUMN -->
    <div class="spec-column">
      <span class="spec-badge" style="background:#20140D; color:#E5A967;">DESIGN SPECIFICATION</span>
      <h2 class="spec-h2" style="color:#20140D;">Tactile, Sensory, High-Conversion.</h2>
      <p class="spec-p">
        Every element is designed to minimize cognitive friction for morning commuters while maximizing average order value through seamless add-ons.
      </p>

      <div class="token-box">
        <div style="font-size:6.5px; font-weight:800; text-transform:uppercase; color:#8C5932;">Core Color Tokens</div>
        <div class="token-grid">
          <div class="token-swatch">
            <div class="swatch-box" style="background:#20140D;"></div>
            <span style="font-weight:700;">Espresso</span>
            <span class="swatch-hex">#20140D</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#C4833D;"></div>
            <span style="font-weight:700;">Caramel</span>
            <span class="swatch-hex">#C4833D</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#FAF7F2;"></div>
            <span style="font-weight:700;">Oat Foam</span>
            <span class="swatch-hex">#FAF7F2</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#2D6A4F;"></div>
            <span style="font-weight:700;">Brew Ready</span>
            <span class="swatch-hex">#2D6A4F</span>
          </div>
        </div>
      </div>

      <div class="feature-list">
        <div class="feature-item">
          <div class="feature-bullet">1</div>
          <div><b>Interactive Drink Customizer:</b> Cup size pill selector (8oz/12oz/16oz), milk chips with oat/almond toggles, and stepped sweetness slider.</div>
        </div>
        <div class="feature-item">
          <div class="feature-bullet">2</div>
          <div><b>Express Pickup Mode:</b> 1-tap checkout with live countdown and high-contrast counter barcode for instantaneous barista handoff.</div>
        </div>
        <div class="feature-item">
          <div class="feature-bullet">3</div>
          <div><b>Digital Bean Stamp Card:</b> Gamified coffee card embedded directly on the home screen to supercharge daily retention.</div>
        </div>
      </div>
    </div>

    <!-- RIGHT 3 PHONES -->
    <div class="three-phones-row">

      <!-- SCREEN 1: PRODUCT DETAIL / CUSTOMIZER -->
      <div class="phone-col">
        <div class="phone-title">A. Drink Customizer</div>
        <div class="phone-chassis" style="background:#FFFFFF;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <!-- Top bar -->
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-weight:800; font-size:5.5px; color:#20140D;">‹ BACK</span>
              <span style="font-size:6px;">❤️</span>
            </div>

            <!-- Hero Coffee Art -->
            <div style="text-align:center; padding:1mm 0;">
              <div style="width:18mm; height:18mm; background:radial-gradient(circle, #F8EFE4 0%, #EFE1D0 100%); border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:12px; box-shadow:0 6px 14px rgba(196,131,61,0.18);">
                ☕
              </div>
              <div style="font-size:7px; font-weight:900; color:#20140D; margin-top:1.5mm;">Salted Caramel Macchiato</div>
              <div style="font-size:4px; color:#8C7769; margin-top:0.5mm;">Espresso layered over cold vanilla oat milk</div>
            </div>

            <!-- Size Selector -->
            <div>
              <div style="font-size:4.5px; font-weight:800; color:#20140D; margin-bottom:1mm;">CUP SIZE</div>
              <div style="display:flex; gap:1.2mm; background:#F7EFE7; padding:0.8mm; border-radius:5px;">
                <div style="flex:1; text-align:center; padding:1.2mm; font-size:4.2px; font-weight:700; color:#6C594C;">S (8oz)</div>
                <div style="flex:1; text-align:center; padding:1.2mm; font-size:4.2px; font-weight:800; background:#20140D; color:#FFF; border-radius:4px;">R (12oz)</div>
                <div style="flex:1; text-align:center; padding:1.2mm; font-size:4.2px; font-weight:700; color:#6C594C;">L (16oz)</div>
              </div>
            </div>

            <!-- Milk Selector -->
            <div>
              <div style="font-size:4.5px; font-weight:800; color:#20140D; margin-bottom:1mm;">MILK SELECTION</div>
              <div style="display:flex; gap:1mm;">
                <span class="chip" style="background:#20140D; color:#FFF; padding:1.4px 4.5px;">Whole Milk</span>
                <span class="chip" style="background:#F7EFE7; color:#4A382C; padding:1.4px 4.5px;">Oat (+120)</span>
                <span class="chip" style="background:#F7EFE7; color:#4A382C; padding:1.4px 4.5px;">Almond</span>
              </div>
            </div>

            <!-- Sweetness -->
            <div style="background:#FBF8F3; border:0.5px solid #EAE0D6; border-radius:5px; padding:1.8mm;">
              <div style="display:flex; justify-content:space-between; font-size:4.2px; font-weight:700;">
                <span>Sweetness Level</span>
                <span style="color:#C4833D; font-weight:800;">50% Half Sweet</span>
              </div>
              <div style="height:1.5mm; background:#EAE0D6; border-radius:2px; margin-top:1.2mm; position:relative;">
                <div style="width:50%; height:100%; background:#C4833D; border-radius:2px;"></div>
              </div>
            </div>

            <!-- Sticky Bottom CTA Bar -->
            <div style="margin-top:auto;">
              <div class="cta-btn" style="background:#20140D; color:#FFFFFF; font-size:5.5px; padding:2.2mm;">
                Add to Cup • PKR 520
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- SCREEN 2: CART & EXPRESS PICKUP -->
      <div class="phone-col">
        <div class="phone-title">B. Express Checkout</div>
        <div class="phone-chassis" style="background:#FAF7F2;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <div style="font-size:7px; font-weight:900; color:#20140D;">My Order</div>

            <!-- Mode Selector -->
            <div style="display:flex; background:#EDE1D3; border-radius:5px; padding:0.8mm;">
              <div style="flex:1; background:#20140D; color:#FFF; text-align:center; padding:1mm; font-weight:800; font-size:4.5px; border-radius:4px;">Pickup (12m)</div>
              <div style="flex:1; text-align:center; padding:1mm; font-weight:700; font-size:4.5px; color:#5A473B;">Dine-In Table</div>
              <div style="flex:1; text-align:center; padding:1mm; font-weight:700; font-size:4.5px; color:#5A473B;">Courier</div>
            </div>

            <!-- Cart Items -->
            <div class="bento-card" style="background:#FFFFFF; border:0.5px solid #EAE0D6;">
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:800;">
                <span>1× Salted Caramel Macchiato</span>
                <span>PKR 520</span>
              </div>
              <div style="font-size:3.8px; color:#8C7769; margin-top:0.5mm;">Regular • Whole Milk • 50% Sugar</div>
              <div style="border-top:0.5px solid #F0E6DC; margin:1.2mm 0;"></div>
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:800;">
                <span>1× Warm Almond Croissant</span>
                <span>PKR 280</span>
              </div>
              <div style="font-size:3.8px; color:#8C7769; margin-top:0.5mm;">Toasted & warm</div>
            </div>

            <!-- Barista Tip -->
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:4.2px; font-weight:700; color:#6C594C;">Tip Barista:</span>
              <div style="display:flex; gap:1mm;">
                <span class="chip" style="background:#EFE6DD; color:#5C4638;">PKR 50</span>
                <span class="chip" style="background:#20140D; color:#FFF;">PKR 100</span>
                <span class="chip" style="background:#EFE6DD; color:#5C4638;">PKR 150</span>
              </div>
            </div>

            <!-- Total Card -->
            <div class="bento-card" style="background:#FFFFFF; border:0.5px solid #EAE0D6; margin-top:auto;">
              <div style="display:flex; justify-content:space-between; font-size:4.5px; color:#8C7769;">
                <span>Subtotal</span><span>PKR 800</span>
              </div>
              <div style="display:flex; justify-content:space-between; font-size:4.5px; color:#8C7769; margin-top:0.5mm;">
                <span>Barista Tip</span><span>PKR 100</span>
              </div>
              <div style="display:flex; justify-content:space-between; font-size:6px; font-weight:900; color:#20140D; margin-top:1.2mm; border-top:0.5px solid #F0E6DC; padding-top:1mm;">
                <span>Total Payable</span><span style="color:#C4833D;">PKR 900</span>
              </div>
              <div class="cta-btn" style="background:#C4833D; color:#FFFFFF; font-size:5.5px; margin-top:1.5mm;">
                Pay with Coffee Wallet ➔
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- SCREEN 3: LIVE BREW TRACKER & QR PASS -->
      <div class="phone-col">
        <div class="phone-title">C. Live Brew Pass</div>
        <div class="phone-chassis" style="background:#FFFFFF;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div><div class="island-pill" style="background:#2D6A4F;"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="text-align:center; padding-bottom:12mm;">
            <span class="chip" style="background:#EBF3EE; color:#2D6A4F; font-size:4.5px; align-self:center; font-weight:800;">● IN PREPARATION</span>
            
            <div style="width:16mm; height:16mm; border-radius:50%; background:#FAF7F2; margin:1mm auto; display:flex; align-items:center; justify-content:center; border:2px solid #C4833D; position:relative;">
              <span style="font-size:10px;">☕</span>
            </div>
            
            <div style="font-size:7px; font-weight:900; color:#20140D;">Grinding & Pulling Shots</div>
            <div style="font-size:4px; color:#8C7769; margin-top:0.5mm;">Barista Ali is preparing your order</div>

            <!-- Progress Timeline -->
            <div style="display:flex; justify-content:center; gap:1.2mm; margin:1.5mm 0;">
              <div style="width:6mm; height:1.2mm; background:#2D6A4F; border-radius:1mm;"></div>
              <div style="width:6mm; height:1.2mm; background:#2D6A4F; border-radius:1mm;"></div>
              <div style="width:6mm; height:1.2mm; background:#EAE0D6; border-radius:1mm;"></div>
            </div>

            <!-- Scannable Pickup Pass -->
            <div class="bento-card" style="background:#FBF8F3; border:1px dashed #C4833D; padding:2mm;">
              <div style="font-size:4px; font-weight:800; color:#8C7769; text-transform:uppercase;">ORDER PICKUP PASS</div>
              <div style="font-size:10px; font-weight:900; color:#20140D; margin-top:0.5mm;">#48</div>
              <div style="width:18mm; height:5mm; background:#20140D; margin:1.2mm auto; border-radius:2px; display:flex; align-items:center; justify-content:center; color:#FFF; font-family:monospace; font-size:4px;">
                |||| | ||||| || ||||
              </div>
              <div style="font-size:3.8px; color:#8C7769;">Show screen at pickup counter</div>
            </div>

            <div class="cta-btn" style="background:#FAF7F2; border:1px solid #EAE0D6; color:#20140D; font-size:4.8px; margin-top:auto;">
              Add to Apple / Google Wallet
            </div>
          </div>
        </div>
      </div>

    </div>

  </div>

  <div class="footer-bar">
    <span>Theme 1: Atelier Roast · Architectural Minimalist Flow</span>
    <span>Page 2 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 3: THEME 2 "AMBER VELVET" (STARBUCKS RESERVE / DARK MODE)
═════════════════════════════════════════════════════════════ -->
<div class="page dark-canvas">
  <div class="top-bar">
    <div>
      <div class="brand-title">
        ⚡ THEME 2: AMBER VELVET · STARBUCKS RESERVE / DARK MODE
        <span class="brand-pill">Night Lounge Luxury</span>
      </div>
      <div class="top-subtitle">Deep obsidian roast, burnished copper glow, frosted smoke glassmorphism, and high-contrast night aesthetics.</div>
    </div>
    <div class="meta-tag">DARK EXPERIENCE SUITE</div>
  </div>

  <div class="showcase-layout">
    
    <!-- LEFT SPEC -->
    <div class="spec-column">
      <span class="spec-badge" style="background:#2A1B12; color:#FF9A3C;">OLED DARK LUXURY</span>
      <h2 class="spec-h2" style="color:#FFFFFF;">Designed for Night Owls & Espresso Connoisseurs.</h2>
      <p class="spec-p">
        Dark mode is proven to increase late-afternoon and evening dwell time. Deep blacks save battery on OLED screens, while glowing amber CTAs deliver instant visual hierarchy.
      </p>

      <div class="token-box">
        <div style="font-size:6.5px; font-weight:800; text-transform:uppercase; color:#FF9A3C;">Dark Token Palette</div>
        <div class="token-grid">
          <div class="token-swatch">
            <div class="swatch-box" style="background:#110C09;"></div>
            <span style="font-weight:700;">Obsidian</span>
            <span class="swatch-hex">#110C09</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#FF9A3C;"></div>
            <span style="font-weight:700;">Amber Neon</span>
            <span class="swatch-hex">#FF9A3C</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#221812;"></div>
            <span style="font-weight:700;">Dark Mocha</span>
            <span class="swatch-hex">#221812</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#00E676;"></div>
            <span style="font-weight:700;">Live Pulse</span>
            <span class="swatch-hex">#00E676</span>
          </div>
        </div>
      </div>

      <div class="feature-list">
        <div class="feature-item">
          <div class="feature-bullet" style="background:#FF9A3C; color:#110C09;">1</div>
          <div><b>Reserve Roast Selection:</b> Single-origin beans from Colombia, Ethiopia, and Sumatra with sensory tasting notes.</div>
        </div>
        <div class="feature-item">
          <div class="feature-bullet" style="background:#FF9A3C; color:#110C09;">2</div>
          <div><b>Table QR Scan & Pay:</b> Dine-in guests scan the table NFC/QR tag and pay instantly via Apple Pay or stored card.</div>
        </div>
        <div class="feature-item">
          <div class="feature-bullet" style="background:#FF9A3C; color:#110C09;">3</div>
          <div><b>Barista KDS Live Sync:</b> Baristas receive instant auditory and visual chimes when complex recipes are submitted.</div>
        </div>
      </div>
    </div>

    <!-- 3 DARK PHONES -->
    <div class="three-phones-row">

      <!-- DARK SCREEN 1: RESERVE BUILDER -->
      <div class="phone-col">
        <div class="phone-title">A. Cold Brew Customizer</div>
        <div class="phone-chassis dark-theme">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-weight:800; font-size:5.5px; color:#A89284;">‹ BACK</span>
              <span style="font-size:6px; color:#FF9A3C;">⚡</span>
            </div>

            <div style="text-align:center; padding:1mm 0;">
              <div style="width:18mm; height:18mm; background:#241812; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:12px; border:1.5px solid #FF9A3C;">
                ⚡
              </div>
              <div style="font-size:7px; font-weight:900; color:#FFFFFF; margin-top:1.5mm;">Smoked Oak Nitro Cold Brew</div>
              <div style="font-size:4px; color:#A89284; margin-top:0.5mm;">20-Hour cold steeped single origin</div>
            </div>

            <!-- Nitro Tap Option -->
            <div class="bento-card" style="background:#1C1410; border:1px solid rgba(255,154,60,0.3);">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:4.8px; font-weight:800; color:#FFFFFF;">Nitro Cascade Pull</div>
                  <div style="font-size:3.8px; color:#A89284;">Infused pure nitrogen foam head</div>
                </div>
                <div style="width:7mm; height:3.8mm; background:#FF9A3C; border-radius:10px; position:relative;">
                  <div style="width:3mm; height:3mm; background:#110C09; border-radius:50%; position:absolute; right:0.4mm; top:0.4mm;"></div>
                </div>
              </div>
            </div>

            <!-- Ice Level -->
            <div>
              <div style="font-size:4.5px; font-weight:800; color:#FF9A3C; margin-bottom:1mm;">ICE PROPORTION</div>
              <div style="display:flex; gap:1.2mm;">
                <span class="chip" style="background:#261B14; color:#A89284;">No Ice</span>
                <span class="chip" style="background:#FF9A3C; color:#110C09; font-weight:900;">Light Ice</span>
                <span class="chip" style="background:#261B14; color:#A89284;">Extra Cold</span>
              </div>
            </div>

            <div class="cta-btn" style="background:#FF9A3C; color:#110C09; font-size:5.5px; font-weight:900; margin-top:auto;">
              Add To Order • PKR 620
            </div>
          </div>
        </div>
      </div>

      <!-- DARK SCREEN 2: TABLE DINE-IN CHECKOUT -->
      <div class="phone-col">
        <div class="phone-title">B. Table QR Checkout</div>
        <div class="phone-chassis dark-theme">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div style="font-size:7px; font-weight:900; color:#FFFFFF;">Table #4 Order</div>
              <span class="chip" style="background:#291C14; color:#FF9A3C;">DINE-IN</span>
            </div>

            <div class="bento-card" style="background:#1B130E; border:1px solid #2F2119;">
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:800; color:#FFF;">
                <span>1× Smoked Oak Cold Brew</span><span>PKR 620</span>
              </div>
              <div style="font-size:3.8px; color:#A89284;">Nitro Pull • Light Ice</div>
              <div style="border-top:0.5px solid #2E2018; margin:1.2mm 0;"></div>
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:800; color:#FFF;">
                <span>1× Dark Truffle Tart</span><span>PKR 350</span>
              </div>
            </div>

            <!-- Table Service Note -->
            <div class="bento-card" style="background:#16100C; border:1px solid #2B1E17; font-size:4.2px; color:#A89284;">
              📍 Barista will serve your order directly to <b>Table #4</b> once ready.
            </div>

            <div class="bento-card" style="background:#1B130E; border:1px solid #2F2119; margin-top:auto;">
              <div style="display:flex; justify-content:space-between; font-size:6px; font-weight:900; color:#FFFFFF;">
                <span>Total Amount</span><span style="color:#FF9A3C;">PKR 970</span>
              </div>
              <div class="cta-btn" style="background:#FF9A3C; color:#110C09; font-size:5.5px; font-weight:900; margin-top:1.5mm;">
                1-Tap Apple / Card Pay ➔
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- DARK SCREEN 3: BARISTA KDS (DARK) -->
      <div class="phone-col">
        <div class="phone-title">C. Live Barista Queue</div>
        <div class="phone-chassis dark-theme" style="background:#0D0907;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div><div class="island-pill" style="background:#00E676;"></div></div>
            <div class="status-icons">KDS</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div style="font-size:6.5px; font-weight:900; color:#FF9A3C;">ESPRESSO BAR KDS</div>
              <span class="chip" style="background:#00E676; color:#000; font-weight:900;">2 PENDING</span>
            </div>

            <!-- Ticket Card 1 -->
            <div class="bento-card" style="background:#1A130E; border-left:3px solid #FF9A3C;">
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:900; color:#FFF;">
                <span>#79 • Table 4</span><span style="color:#FF9A3C;">Just Now</span>
              </div>
              <div style="font-size:4.8px; font-weight:800; color:#FFF; margin-top:1mm;">1× Smoked Oak Cold Brew</div>
              <div style="font-size:3.8px; color:#A89284;">• Nitro Pull • Light Ice</div>
              <div style="font-size:4.8px; font-weight:800; color:#FFF; margin-top:0.8mm;">1× Dark Truffle Tart</div>
              <div class="cta-btn" style="background:#FF9A3C; color:#110C09; padding:1.2mm; font-size:4.5px; font-weight:900; margin-top:1.5mm;">
                Mark Ready for Table ➔
              </div>
            </div>

            <!-- Ticket Card 2 -->
            <div class="bento-card" style="background:#16100C; border-left:3px solid #6C5446;">
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:900; color:#A89284;">
                <span>#80 • Counter</span><span>3m ago</span>
              </div>
              <div style="font-size:4.8px; font-weight:800; color:#FFF; margin-top:1mm;">2× Cortado (Whole Milk)</div>
            </div>
          </div>
        </div>
      </div>

    </div>

  </div>

  <div class="footer-bar">
    <span>Theme 2: Amber Velvet · Starbucks Reserve Night Roastery</span>
    <span>Page 3 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 4: THEME 3 "OAT & BOTANICAL" (COPENHAGEN MATCHA)
═════════════════════════════════════════════════════════════ -->
<div class="page" style="background:#F4F8F5;">
  <div class="top-bar">
    <div>
      <div class="brand-title">
        🌿 THEME 3: OAT & BOTANICAL · SCANDINAVIAN CAFE
        <span class="brand-pill" style="background:#223D32; color:#FFF;">Clean Aesthetic</span>
      </div>
      <div class="top-subtitle">Inspired by Blank Street and Copenhagen bakeries. Forest matcha, warm pistachio, oat foam, and eco-friendly rituals.</div>
    </div>
    <div class="meta-tag">SUSTAINABLE LIFESTYLE</div>
  </div>

  <div class="showcase-layout">
    
    <!-- LEFT SPEC -->
    <div class="spec-column">
      <span class="spec-badge" style="background:#223D32; color:#D8EADB;">NORDIC LIFESTYLE</span>
      <h2 class="spec-h2" style="color:#223D32;">Calming, Wholesome, Social.</h2>
      <p class="spec-p" style="color:#4B6458;">
        Ideal for organic specialty tea bars, ceremonial matcha, cold-pressed juices, and artisanal sourdough bakeries. The design breathes elegance and wellness.
      </p>

      <div class="token-box">
        <div style="font-size:6.5px; font-weight:800; text-transform:uppercase; color:#223D32;">Botanical Palette</div>
        <div class="token-grid">
          <div class="token-swatch">
            <div class="swatch-box" style="background:#223D32;"></div>
            <span style="font-weight:700;">Matcha</span>
            <span class="swatch-hex">#223D32</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#4A7C68;"></div>
            <span style="font-weight:700;">Sage</span>
            <span class="swatch-hex">#4A7C68</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#F4F8F5;"></div>
            <span style="font-weight:700;">Pistachio</span>
            <span class="swatch-hex">#F4F8F5</span>
          </div>
          <div class="token-swatch">
            <div class="swatch-box" style="background:#D88B6E;"></div>
            <span style="font-weight:700;">Berry Pop</span>
            <span class="swatch-hex">#D88B6E</span>
          </div>
        </div>
      </div>

      <div class="feature-list">
        <div class="feature-item">
          <div class="feature-bullet" style="background:#223D32; color:#FFF;">1</div>
          <div><b>Tumbler Pass Tracking:</b> Rewards customers who bring their own cups with instant discounts and eco-impact stats.</div>
        </div>
        <div class="feature-item">
          <div class="feature-bullet" style="background:#223D32; color:#FFF;">2</div>
          <div><b>Fresh Bakery Bundles:</b> Cross-sells warm morning pastries (cinnamon buns, sourdough toasts) with intelligent pairing logic.</div>
        </div>
        <div class="feature-item">
          <div class="feature-bullet" style="background:#223D32; color:#FFF;">3</div>
          <div><b>Tea Grade Certification:</b> Highlights organic single-estate tea origins (Uji, Shizuoka) with brewing temperatures.</div>
        </div>
      </div>
    </div>

    <!-- 3 BOTANICAL PHONES -->
    <div class="three-phones-row">

      <!-- SCREEN 1: MATCHA BUILDER -->
      <div class="phone-col">
        <div class="phone-title">A. Matcha Builder</div>
        <div class="phone-chassis" style="background:#FFFFFF;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <div style="font-size:5.5px; font-weight:800; color:#223D32;">‹ BACK</div>

            <div style="text-align:center; padding:1mm 0;">
              <div style="width:18mm; height:18mm; background:#EBF4F0; border-radius:50%; margin:0 auto; display:flex; align-items:center; justify-content:center; font-size:12px;">
                🍵
              </div>
              <div style="font-size:7px; font-weight:900; color:#223D32; margin-top:1.5mm;">Iced Ceremonial Matcha</div>
              <div style="font-size:4px; color:#5D7C6F; margin-top:0.5mm;">First harvest Uji green tea with oat milk</div>
            </div>

            <!-- Grade Badge -->
            <div class="bento-card" style="background:#EBF4F0; border:1px solid #D1E5DC; display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-size:4.8px; font-weight:800; color:#223D32;">Ceremonial Grade A</div>
                <div style="font-size:3.8px; color:#5D7C6F;">Stone ground, shade grown</div>
              </div>
              <span class="chip" style="background:#223D32; color:#FFF;">KYOTO</span>
            </div>

            <!-- Sweetener -->
            <div>
              <div style="font-size:4.5px; font-weight:800; color:#223D32; margin-bottom:1mm;">SWEETENER</div>
              <div style="display:flex; gap:1.2mm;">
                <span class="chip" style="background:#223D32; color:#FFF;">Raw Agave</span>
                <span class="chip" style="background:#EBF4F0; color:#223D32;">Vanilla Bean</span>
                <span class="chip" style="background:#EBF4F0; color:#223D32;">Unsweetened</span>
              </div>
            </div>

            <div class="cta-btn" style="background:#223D32; color:#FFFFFF; font-size:5.5px; font-weight:800; margin-top:auto;">
              Add to Bag • PKR 580
            </div>
          </div>
        </div>
      </div>

      <!-- SCREEN 2: BAKERY CROSS-SELL -->
      <div class="phone-col">
        <div class="phone-title">B. Bakery Basket</div>
        <div class="phone-chassis" style="background:#F6F9F7;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="padding-bottom:12mm;">
            <div style="font-size:7px; font-weight:900; color:#223D32;">Your Morning Basket</div>

            <div class="bento-card" style="background:#FFFFFF; border:0.5px solid #D1E5DC;">
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:800; color:#223D32;">
                <span>1× Iced Ceremonial Matcha</span><span>PKR 580</span>
              </div>
              <div style="font-size:3.8px; color:#5D7C6F;">Oat Milk • Agave</div>
              <div style="border-top:0.5px solid #EAEFEA; margin:1.2mm 0;"></div>
              <div style="display:flex; justify-content:space-between; font-size:5px; font-weight:800; color:#223D32;">
                <span>1× Cardamom Bun</span><span>PKR 340</span>
              </div>
            </div>

            <!-- Eco Tumbler Discount -->
            <div class="bento-card" style="background:#E4EFE8; border:1px solid #C4DCCE; display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:4.2px; font-weight:800; color:#223D32;">🌱 Tumbler Discount Applied</span>
              <span style="font-size:4.5px; font-weight:900; color:#223D32;">-PKR 50</span>
            </div>

            <div class="bento-card" style="background:#FFFFFF; border:0.5px solid #D1E5DC; margin-top:auto;">
              <div style="display:flex; justify-content:space-between; font-size:6px; font-weight:900; color:#223D32;">
                <span>Total Amount</span><span style="color:#223D32;">PKR 870</span>
              </div>
              <div class="cta-btn" style="background:#223D32; color:#FFFFFF; font-size:5.5px; font-weight:800; margin-top:1.5mm;">
                Place Pickup Order
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- SCREEN 3: PICKUP READY NOTIFICATION -->
      <div class="phone-col">
        <div class="phone-title">C. Pickup Alert</div>
        <div class="phone-chassis" style="background:#FFFFFF;">
          <div class="status-row">
            <span class="status-time">9:41</span>
            <div class="island"><div class="island-cam"></div><div class="island-pill" style="background:#223D32;"></div></div>
            <div class="status-icons">5G</div>
          </div>
          <div class="screen-content" style="text-align:center; padding-bottom:12mm;">
            <span class="chip" style="background:#E4EFE8; color:#223D32; font-size:4.5px; align-self:center; font-weight:900;">✓ READY AT BAR</span>
            
            <div style="width:16mm; height:16mm; border-radius:50%; background:#F2F8F5; margin:1mm auto; display:flex; align-items:center; justify-content:center; border:2px solid #223D32;">
              <span style="font-size:10px;">🍵</span>
            </div>

            <div style="font-size:7px; font-weight:900; color:#223D32;">Your Matcha is Ready!</div>
            <div style="font-size:4px; color:#5D7C6F; margin-top:0.5mm;">Waiting at Counter Bar B</div>

            <div class="bento-card" style="background:#F6F9F7; border:1px solid #D1E5DC; padding:2mm;">
              <div style="font-size:4px; font-weight:800; color:#5D7C6F;">PICKUP PASS</div>
              <div style="font-size:10px; font-weight:900; color:#223D32; margin-top:0.5mm;">#92</div>
              <div style="font-size:3.8px; color:#5D7C6F; margin-top:0.8mm;">Scanned by Barista Maya</div>
            </div>

            <div class="cta-btn" style="background:#223D32; color:#FFFFFF; font-size:5px; margin-top:auto;">
              I Have Collected My Order
            </div>
          </div>
        </div>
      </div>

    </div>

  </div>

  <div class="footer-bar">
    <span>Theme 3: Oat & Botanical · Blank Street Scandinavian Lifestyle</span>
    <span>Page 4 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     PAGE 5: DESIGN SYSTEM SPECS & IMPLEMENTATION GUIDE
═════════════════════════════════════════════════════════════ -->
<div class="page">
  <div class="top-bar">
    <div>
      <div class="brand-title">
        🛠️ IMPLEMENTATION BLUEPRINT & CODE TOKENS FOR F:\\SAMAD\\COFEE-SHOPE
        <span class="brand-pill" style="background:#20140D; color:#FFF;">Ready to Deploy</span>
      </div>
      <div class="top-subtitle">Direct drop-in theme file replacement for mobile-app/src/theme/index.ts and core component architecture.</div>
    </div>
    <div class="meta-tag">REACT NATIVE EXPO + TAILWIND</div>
  </div>

  <div style="display:grid; grid-template-columns:1fr 1fr; gap:6mm; height:calc(100% - 24mm); align-items:stretch;">
    
    <!-- LEFT: THEME CODE BLOCK -->
    <div style="background:#140F0C; border-radius:8px; padding:3.5mm; color:#E5D7CD; font-family:monospace; font-size:5.5px; line-height:1.45; overflow:hidden; border:1px solid #33241A;">
      <div style="color:#FF9A3C; font-weight:800; font-size:6.5px; margin-bottom:2mm;">// mobile-app/src/theme/index.ts (Velvet Espresso Theme)</div>
      
      <span style="color:#E5A967;">export const colors = {</span><br/>
      &nbsp;&nbsp;bg: <span style="color:#A8D5BA;">'#FAF7F2'</span>, <span style="color:#7D685B;">// Warm latte foam surface</span><br/>
      &nbsp;&nbsp;surface: <span style="color:#A8D5BA;">'#FFFFFF'</span>,<br/>
      &nbsp;&nbsp;surfaceTint: <span style="color:#A8D5BA;">'#F6EFE7'</span>,<br/>
      &nbsp;&nbsp;ink: <span style="color:#A8D5BA;">'#20140D'</span>, <span style="color:#7D685B;">// Dark roast primary text</span><br/>
      &nbsp;&nbsp;textSecondary: <span style="color:#A8D5BA;">'#6C594C'</span>,<br/>
      &nbsp;&nbsp;muted: <span style="color:#A8D5BA;">'#9C8779'</span>,<br/>
      &nbsp;&nbsp;primary: <span style="color:#A8D5BA;">'#20140D'</span>, <span style="color:#7D685B;">// Espresso black brand CTA</span><br/>
      &nbsp;&nbsp;primaryDark: <span style="color:#A8D5BA;">'#120B07'</span>,<br/>
      &nbsp;&nbsp;primaryTint: <span style="color:#A8D5BA;">'#EFE6DD'</span>,<br/>
      &nbsp;&nbsp;accent: <span style="color:#A8D5BA;">'#C4833D'</span>, <span style="color:#7D685B;">// Caramel gold highlight</span><br/>
      &nbsp;&nbsp;accentTint: <span style="color:#A8D5BA;">'#FBF2E8'</span>,<br/>
      &nbsp;&nbsp;success: <span style="color:#A8D5BA;">'#2D6A4F'</span>, <span style="color:#7D685B;">// Brew ready green</span><br/>
      &nbsp;&nbsp;successBg: <span style="color:#A8D5BA;">'#EBF3EE'</span>,<br/>
      &nbsp;&nbsp;warning: <span style="color:#A8D5BA;">'#D97706'</span>,<br/>
      &nbsp;&nbsp;danger: <span style="color:#A8D5BA;">'#DC2626'</span>,<br/>
      &nbsp;&nbsp;line: <span style="color:#A8D5BA;">'#EAE0D6'</span>,<br/>
      &nbsp;&nbsp;lineSoft: <span style="color:#A8D5BA;">'#F2E9E1'</span>,<br/>
      <span style="color:#E5A967;">};</span><br/><br/>
      
      <span style="color:#E5A967;">export const radius = {</span><br/>
      &nbsp;&nbsp;sm: <span style="color:#C4833D;">6</span>,<br/>
      &nbsp;&nbsp;md: <span style="color:#C4833D;">12</span>, <span style="color:#7D685B;">// Cards & Bento containers</span><br/>
      &nbsp;&nbsp;lg: <span style="color:#C4833D;">18</span>,<br/>
      &nbsp;&nbsp;xl: <span style="color:#C4833D;">26</span>, <span style="color:#7D685B;">// Floating bottom dock</span><br/>
      &nbsp;&nbsp;full: <span style="color:#C4833D;">9999</span>, <span style="color:#7D685B;">// Pills & badges</span><br/>
      <span style="color:#E5A967;">};</span>
    </div>

    <!-- RIGHT: STEP-BY-STEP ADAPTATION PLAN -->
    <div style="display:flex; flex-direction:column; gap:3mm;">
      
      <div style="background:#FFFFFF; border:1px solid #EAE0D6; border-radius:8px; padding:3.5mm;">
        <div style="font-size:7px; font-weight:800; color:#20140D; margin-bottom:1.5mm;">1. Mobile App Migration Steps</div>
        <div style="font-size:6px; line-height:1.5; color:#5A473B;">
          • <b>Theme Swap:</b> Replace `mobile-app/src/theme/index.ts` with the Velvet Espresso token file shown on the left.<br/>
          • <b>Bottom Bar Floating Dock:</b> Update `MainTabNavigator.tsx` to render the floating rounded dock instead of default bar.<br/>
          • <b>Drink Customizer Screen:</b> Create `DrinkCustomizerModal.tsx` supporting size chips, milk choices, and sweetness levels.<br/>
          • <b>Bento Reorder Card:</b> Replace the 19L bottle card in `HomeScreen.tsx` with the "Your Usual" 1-tap card.
        </div>
      </div>

      <div style="background:#FFFFFF; border:1px solid #EAE0D6; border-radius:8px; padding:3.5mm;">
        <div style="font-size:7px; font-weight:800; color:#20140D; margin-bottom:1.5mm;">2. Backend Schema Adjustments</div>
        <div style="font-size:6px; line-height:1.5; color:#5A473B;">
          • In `backend/products/models.py`: Add `ProductOption` (size, milk, sugar) models linked to `Product`.<br/>
          • In `backend/orders/models.py`: Add `fulfillment_mode` (pickup, dine_in, delivery) and `table_number`.<br/>
          • Replace water plant settings with `CafeSettings` (estimated prep time: 10 mins).
        </div>
      </div>

      <div style="background:#FFFFFF; border:1px solid #EAE0D6; border-radius:8px; padding:3.5mm;">
        <div style="font-size:7px; font-weight:800; color:#20140D; margin-bottom:1.5mm;">3. Web Admin / Barista KDS Screen</div>
        <div style="font-size:6px; line-height:1.5; color:#5A473B;">
          • Build a high-contrast Kitchen Display Screen `/kds` for tablet mounting on the barista espresso machine.<br/>
          • Automatic live polling or WebSockets updating orders in real time with an audio bell chime.
        </div>
      </div>

    </div>

  </div>

  <div class="footer-bar">
    <span>Next-Gen Coffee Shop Mobile UI System · Implementation Blueprint</span>
    <span>Page 5 of 5</span>
  </div>
</div>

</body>
</html>
"""

def generate_pdf():
    html_file = os.path.abspath("docs/coffee-shop-modern-mobile-ui.html")
    pdf_file_ecom = os.path.abspath("docs/coffee-shop-modern-mobile-ui.pdf")
    pdf_file_coffee = os.path.abspath(r"F:\samad\cofee-shope\docs\coffee-shop-modern-mobile-ui.pdf")
    pdf_file_brain = os.path.abspath(r"C:\Users\THINKBOOK\.gemini\antigravity\brain\fd536638-a1fb-49f9-a253-9b4930fbc30d\coffee-shop-modern-mobile-ui.pdf")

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

    print("Running headless Chrome print-to-pdf for landscape modern UI...")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print("Chrome error:", res.stderr)
        return False

    print("Created:", pdf_file_ecom)
    os.makedirs(os.path.dirname(pdf_file_coffee), exist_ok=True)
    try:
        shutil.copyfile(pdf_file_ecom, pdf_file_coffee)
        print("Copied to:", pdf_file_coffee)
    except Exception as e:
        print("Could not copy to coffee-shope:", e)

    os.makedirs(os.path.dirname(pdf_file_brain), exist_ok=True)
    try:
        shutil.copyfile(pdf_file_ecom, pdf_file_brain)
        print("Copied to:", pdf_file_brain)
    except Exception as e:
        print("Could not copy to brain:", e)

    # Also try writing to original filename if not locked
    for orig in [
        os.path.abspath("docs/coffee-shop-mobile-ui-themes.pdf"),
        os.path.abspath(r"F:\samad\cofee-shope\docs\coffee-shop-mobile-ui-themes.pdf"),
        os.path.abspath(r"C:\Users\THINKBOOK\.gemini\antigravity\brain\fd536638-a1fb-49f9-a253-9b4930fbc30d\coffee-shop-mobile-ui-themes.pdf")
    ]:
        try:
            shutil.copyfile(pdf_file_ecom, orig)
            print("Also updated:", orig)
        except Exception:
            pass

    return True

if __name__ == "__main__":
    generate_pdf()
