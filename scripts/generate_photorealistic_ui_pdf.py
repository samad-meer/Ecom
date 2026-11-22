import os
import subprocess
import shutil

ASSET_DIR = os.path.abspath("docs/assets")

img_showcase = os.path.join(ASSET_DIR, "coffee_app_theme_showcase.jpg").replace(os.sep, "/")
img_home = os.path.join(ASSET_DIR, "coffee_app_home_screen.jpg").replace(os.sep, "/")
img_customizer = os.path.join(ASSET_DIR, "coffee_app_drink_customizer.jpg").replace(os.sep, "/")
img_tracker = os.path.join(ASSET_DIR, "coffee_app_brew_tracker.jpg").replace(os.sep, "/")

HTML_CONTENT = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Coffee Shop Mobile UI Presentation</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800;900&family=Outfit:wght@400;500;600;700;800;900&family=Space+Grotesk:wght@600;700&display=swap');

  @page {{
    size: 297mm 210mm; /* A4 Landscape */
    margin: 0;
  }}

  * {{
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    -webkit-font-smoothing: antialiased;
  }}

  body {{
    font-family: 'Plus Jakarta Sans', -apple-system, sans-serif;
    color: #1A120B;
    background: #0E0A08;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }}

  .slide {{
    width: 297mm;
    height: 210mm;
    page-break-after: always;
    position: relative;
    padding: 11mm 13mm 9mm 13mm;
    overflow: hidden;
    background: #FAF7F2;
    display: flex;
    flex-direction: column;
  }}

  .slide.dark-theme {{
    background: #100C09;
    color: #F8EFE9;
  }}

  /* Top Bar */
  .top-header {{
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    border-bottom: 1.5px solid rgba(0,0,0,0.08);
    padding-bottom: 6px;
    margin-bottom: 8px;
  }}
  .dark-theme .top-header {{
    border-color: rgba(255,255,255,0.1);
  }}
  .header-brand {{
    font-family: 'Outfit', sans-serif;
    font-size: 15px;
    font-weight: 900;
    letter-spacing: -0.3px;
    color: #1A120B;
    display: flex;
    align-items: center;
    gap: 6px;
  }}
  .dark-theme .header-brand {{
    color: #FFFFFF;
  }}
  .header-tag {{
    font-size: 7px;
    font-weight: 800;
    background: #C68642;
    color: #FFFFFF;
    padding: 2.5px 7px;
    border-radius: 12px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }}
  .header-sub {{
    font-size: 8px;
    color: #7D695B;
    font-weight: 500;
    margin-top: 1px;
  }}
  .dark-theme .header-sub {{
    color: #A38C7D;
  }}
  .meta-tag {{
    font-family: 'Space Grotesk', monospace;
    font-size: 7.5px;
    color: #9C897C;
  }}

  /* Bottom Bar */
  .bottom-footer {{
    margin-top: auto;
    border-top: 1px solid rgba(0,0,0,0.08);
    padding-top: 5px;
    display: flex;
    justify-content: space-between;
    font-size: 7px;
    color: #9C897C;
  }}
  .dark-theme .bottom-footer {{
    border-color: rgba(255,255,255,0.08);
    color: #8C786A;
  }}

  /* Content Split */
  .split-layout {{
    display: grid;
    grid-template-columns: 124mm 1fr;
    gap: 9mm;
    height: calc(100% - 22mm);
    align-items: center;
  }}

  .reverse-split {{
    grid-template-columns: 1fr 124mm;
  }}

  .full-hero-layout {{
    display: flex;
    flex-direction: column;
    height: calc(100% - 22mm);
    gap: 5mm;
  }}

  /* Image Containers */
  .hero-render-card {{
    width: 100%;
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 16px 36px -10px rgba(24, 15, 10, 0.28), 0 0 0 1px rgba(0,0,0,0.08);
    position: relative;
    background: #18120E;
  }}
  .dark-theme .hero-render-card {{
    box-shadow: 0 16px 40px -10px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255,255,255,0.1);
  }}
  .hero-render-card img {{
    width: 100%;
    height: auto;
    display: block;
    object-fit: cover;
  }}

  .phone-render-card {{
    height: 145mm;
    border-radius: 18px;
    overflow: hidden;
    box-shadow: 0 18px 40px -8px rgba(26, 17, 11, 0.3), 0 0 0 1px rgba(0,0,0,0.08);
    background: #1C1510;
    display: flex;
    align-items: center;
    justify-content: center;
  }}
  .dark-theme .phone-render-card {{
    box-shadow: 0 18px 45px -8px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255,255,255,0.1);
  }}
  .phone-render-card img {{
    height: 100%;
    width: auto;
    display: block;
    object-fit: contain;
  }}

  /* Text & Feature Callouts */
  .spec-h1 {{
    font-family: 'Outfit', sans-serif;
    font-size: 23px;
    font-weight: 900;
    line-height: 1.15;
    letter-spacing: -0.4px;
    color: #1A120B;
  }}
  .dark-theme .spec-h1 {{
    color: #FFFFFF;
  }}
  .spec-desc {{
    font-size: 8.5px;
    line-height: 1.5;
    color: #635043;
    margin-top: 2.5mm;
  }}
  .dark-theme .spec-desc {{
    color: #BCAAA0;
  }}

  .card-box {{
    background: #FFFFFF;
    border: 1px solid rgba(0,0,0,0.08);
    border-radius: 10px;
    padding: 3.5mm;
    box-shadow: 0 6px 16px rgba(0,0,0,0.04);
  }}
  .dark-theme .card-box {{
    background: #18120E;
    border-color: rgba(255,255,255,0.09);
    box-shadow: 0 8px 20px rgba(0,0,0,0.4);
  }}

  .callout-list {{
    display: flex;
    flex-direction: column;
    gap: 3mm;
    margin-top: 3.5mm;
  }}
  .callout-row {{
    display: flex;
    gap: 3mm;
    align-items: flex-start;
  }}
  .callout-num {{
    width: 5mm;
    height: 5mm;
    border-radius: 50%;
    background: #C68642;
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 900;
    font-size: 5.5px;
    flex-shrink: 0;
    margin-top: 0.5px;
  }}
  .callout-text h4 {{
    font-size: 8px;
    font-weight: 800;
    color: #1A120B;
  }}
  .dark-theme .callout-text h4 {{
    color: #FFFFFF;
  }}
  .callout-text p {{
    font-size: 7px;
    line-height: 1.4;
    color: #6E5A4D;
    margin-top: 0.5mm;
  }}
  .dark-theme .callout-text p {{
    color: #B59E91;
  }}

  /* Swatches */
  .swatch-row {{
    display: flex;
    gap: 2mm;
    margin-top: 2.5mm;
  }}
  .swatch-chip {{
    flex: 1;
    border-radius: 6px;
    padding: 2mm;
    color: #FFF;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    height: 12mm;
    box-shadow: inset 0 0 0 0.5px rgba(255,255,255,0.2);
  }}
  .swatch-chip span {{
    font-size: 5px;
    font-weight: 800;
    text-shadow: 0 1px 2px rgba(0,0,0,0.4);
  }}
  .swatch-chip small {{
    font-family: 'Space Grotesk', monospace;
    font-size: 4px;
    opacity: 0.9;
  }}
</style>
</head>
<body>

<!-- ═════════════════════════════════════════════════════════════
     SLIDE 1: 3D STUDIO SHOWCASE HERO (3 ANGLED PHONES)
═════════════════════════════════════════════════════════════ -->
<div class="slide dark-theme" style="background: radial-gradient(circle at 50% 20%, #1A120D 0%, #0B0806 100%);">
  <div class="top-header">
    <div>
      <div class="header-brand">
        ☕ VELVET ROAST · NEXT-GEN SPECIALTY COFFEE MOBILE UI
        <span class="header-tag">3D Studio Showcase</span>
      </div>
      <div class="header-sub">High-fidelity 2026 mobile design standards. Built for sensory indulgence, rapid ordering, and daily coffee rituals.</div>
    </div>
    <div class="meta-tag">FOR F:\\SAMAD\\COFEE-SHOPE</div>
  </div>

  <div class="full-hero-layout">
    <!-- Hero Image 16:9 Showcase -->
    <div class="hero-render-card" style="height: 118mm;">
      <img src="file:///{img_showcase}" alt="3D Studio Theme Showcase" style="width:100%; height:100%; object-fit:cover; object-position:center;" />
    </div>

    <!-- 3 Themes Feature Strip -->
    <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:4mm;">
      <div class="card-box">
        <div style="font-size:6px; font-weight:800; color:#E5A967; text-transform:uppercase;">THEME 1 • LEFT PHONE</div>
        <div style="font-size:9px; font-weight:900; color:#FFF; margin-top:0.5mm;">Atelier Minimalist (% Arabica)</div>
        <p style="font-size:6.8px; color:#A89587; line-height:1.4; margin-top:1mm;">
          Clean architectural luxury. Oat milk canvas, warm charcoal typography, and single-origin pour-over focus.
        </p>
      </div>

      <div class="card-box" style="border-color:#C68642;">
        <div style="font-size:6px; font-weight:800; color:#FF9A3C; text-transform:uppercase;">THEME 2 • HERO CENTER (RECOMMENDED)</div>
        <div style="font-size:9px; font-weight:900; color:#FFF; margin-top:0.5mm;">Amber Velvet (Starbucks Reserve)</div>
        <p style="font-size:6.8px; color:#A89587; line-height:1.4; margin-top:1mm;">
          Obsidian dark roast glassmorphism, burning caramel-amber glowing CTAs, and cold cascade nitro taps.
        </p>
      </div>

      <div class="card-box">
        <div style="font-size:6px; font-weight:800; color:#78C09B; text-transform:uppercase;">THEME 3 • RIGHT PHONE</div>
        <div style="font-size:9px; font-weight:900; color:#FFF; margin-top:0.5mm;">Sage Botanical (Blank Street)</div>
        <p style="font-size:6.8px; color:#A89587; line-height:1.4; margin-top:1mm;">
          Copenhagen minimalist organic tea & coffee bar. Forest matcha, warm sourdough pastries, and tumbler discounts.
        </p>
      </div>
    </div>
  </div>

  <div class="bottom-footer">
    <span>Velvet Roast · 3D Studio Showcase</span>
    <span>Slide 1 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     SLIDE 2: HOME SCREEN (BENTO GRID ARCHITECTURE)
═════════════════════════════════════════════════════════════ -->
<div class="slide">
  <div class="top-header">
    <div>
      <div class="header-brand">
        ☕ 01 · THE MODERN BENTO HOME SCREEN
        <span class="header-tag" style="background:#20140D;">Tactile Hierarchy</span>
      </div>
      <div class="header-sub">Engineered to drive repeat daily coffee habits through 1-tap reorders and sensory beverage photography.</div>
    </div>
    <div class="meta-tag">IPHONE 16 PRO RENDER</div>
  </div>

  <div class="split-layout">
    <!-- Render Image Card -->
    <div class="phone-render-card">
      <img src="file:///{img_home}" alt="Coffee App Home Screen UI" />
    </div>

    <!-- UI Specs & Details -->
    <div>
      <span style="font-size:6.5px; font-weight:800; color:#C68642; text-transform:uppercase; letter-spacing:0.8px;">SCREEN ANATOMY</span>
      <h1 class="spec-h1" style="margin-top:1mm;">Ritual Reordering & Daily Habits.</h1>
      <p class="spec-desc">
        Unlike water delivery, coffee users order the exact same beverage 5 days a week. The Home Screen eliminates menu hunting through an intelligent Bento Grid reorder engine.
      </p>

      <div class="callout-list">
        <div class="callout-row">
          <div class="callout-num">1</div>
          <div class="callout-text">
            <h4>"Your Morning Usual" Hero Bento Card</h4>
            <p>Prominent card showing real ribbed-glassware iced caramel latte photography with glistening condensation droplets and a 1-tap re-order button ($5.40).</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">2</div>
          <div class="callout-text">
            <h4>Velvet Club: Digital Bean Stamp Pass</h4>
            <p>Embedded gamified punch card showing "6 of 8 beans collected". Unlocks automatic free drink voucher at 8th cup to drive weekly retention.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">3</div>
          <div class="callout-text">
            <h4>Scrollable Category Chips with Micro-Icons</h4>
            <p>Instant category filters for Espresso, Cold Brew, Matcha, and Bakery with tactile active states.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">4</div>
          <div class="callout-text">
            <h4>Floating Frosted-Glass Bottom Navigation Dock</h4>
            <p>Subtle translucent pill hovering over content with blur backdrop and glowing active indicators.</p>
          </div>
        </div>
      </div>

      <!-- Color Swatches -->
      <div class="swatch-row">
        <div class="swatch-chip" style="background:#20140D;"><span>Espresso Noir</span><small>#20140D</small></div>
        <div class="swatch-chip" style="background:#C68642;"><span>Caramel Crema</span><small>#C68642</small></div>
        <div class="swatch-chip" style="background:#EDE3D8; color:#3A271C;"><span>Oat Foam</span><small>#EDE3D8</small></div>
      </div>
    </div>
  </div>

  <div class="bottom-footer">
    <span>Velvet Roast · Screen 01: Home Screen Bento Grid</span>
    <span>Slide 2 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     SLIDE 3: 3D DRINK CUSTOMIZER SCREEN
═════════════════════════════════════════════════════════════ -->
<div class="slide">
  <div class="top-header">
    <div>
      <div class="header-brand">
        ☕ 02 · INTERACTIVE 3D DRINK CUSTOMIZER
        <span class="header-tag">Sensory Recipe Builder</span>
      </div>
      <div class="header-sub">High-fidelity coffee customizer with segmented 3D size pills, alternative milk chips, and glowing sweetness dials.</div>
    </div>
    <div class="meta-tag">CONVERSION OPTIMIZED</div>
  </div>

  <div class="split-layout reverse-split">
    <!-- UI Specs & Details (Left) -->
    <div>
      <span style="font-size:6.5px; font-weight:800; color:#C68642; text-transform:uppercase; letter-spacing:0.8px;">INTERACTIVE CONTROLS</span>
      <h1 class="spec-h1" style="margin-top:1mm;">Every Sip Crafted Exactly to Taste.</h1>
      <p class="spec-desc">
        Coffee drinkers care deeply about milk choices, temperature, and sweetness. This screen turns beverage customization into a satisfying tactile ritual.
      </p>

      <div class="callout-list">
        <div class="callout-row">
          <div class="callout-num">1</div>
          <div class="callout-text">
            <h4>Hero Ribbed Glassware Presentation</h4>
            <p>Photorealistic layered iced latte in fluted glassware, showing micro-gradations from dark espresso to creamy oat milk with crystal ice cubes.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">2</div>
          <div class="callout-text">
            <h4>3D Segmented Cup Size Pill</h4>
            <p>Tactile toggle for Small (8oz), Regular (12oz) with amber glow, and Large (16oz), updating real-time price deltas.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">3</div>
          <div class="callout-text">
            <h4>Alternative Milk & Dairy Selector</h4>
            <p>Choice pills for Oat Milk (Oatly), Almond Milk, and Whole Dairy with delicate micro-icons.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">4</div>
          <div class="callout-text">
            <h4>Illuminated Sweetness Arc Slider</h4>
            <p>Continuous sweetness gauge showing "50% Honey Comb Sweetness" with warm golden visual feedback.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num">5</div>
          <div class="callout-text">
            <h4>Floating Bottom CTA with Quantity Stepper</h4>
            <p>Frosted glass action sheet with quantity stepper and prominent amber-gold 'Add to Cup • $5.20' button.</p>
          </div>
        </div>
      </div>
    </div>

    <!-- Render Image Card (Right) -->
    <div class="phone-render-card">
      <img src="file:///{img_customizer}" alt="Coffee Drink Customizer UI" />
    </div>
  </div>

  <div class="bottom-footer">
    <span>Velvet Roast · Screen 02: Drink Customizer Engine</span>
    <span>Slide 3 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     SLIDE 4: LIVE BREW TRACKER & PICKUP PASS
═════════════════════════════════════════════════════════════ -->
<div class="slide dark-theme" style="background:#110C09;">
  <div class="top-header">
    <div>
      <div class="header-brand">
        ☕ 03 · LIVE BREW TRACKER & PICKUP PASS
        <span class="header-tag" style="background:#FF9A3C; color:#110C09;">Dynamic Island Integration</span>
      </div>
      <div class="header-sub">Real-time barista preparation tracking, circular steam animation, and 1-second scannable counter pickup pass.</div>
    </div>
    <div class="meta-tag">ZERO WAITING TIME</div>
  </div>

  <div class="split-layout">
    <!-- Render Image Card (Left) -->
    <div class="phone-render-card">
      <img src="file:///{img_tracker}" alt="Live Brew Tracker & Pickup Pass UI" />
    </div>

    <!-- UI Specs & Details (Right) -->
    <div>
      <span style="font-size:6.5px; font-weight:800; color:#FF9A3C; text-transform:uppercase; letter-spacing:0.8px;">ORDER FULFILLMENT</span>
      <h1 class="spec-h1" style="color:#FFF; margin-top:1mm;">Skip the Line. Coffee Ready on Arrival.</h1>
      <p class="spec-desc">
        Nobody likes waiting in a cafe queue. This screen provides transparent live order status and an instant digital ticket for frictionless counter collection.
      </p>

      <div class="callout-list">
        <div class="callout-row">
          <div class="callout-num" style="background:#FF9A3C; color:#110C09;">1</div>
          <div class="callout-text">
            <h4>Dynamic Island Live Activity</h4>
            <p>Expanded island showing a steaming coffee cup icon, "Brewing Flat White • Ready in 3m", and a green live pulse.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num" style="background:#FF9A3C; color:#110C09;">2</div>
          <div class="callout-text">
            <h4>Glowing Circular Steam Progress Ring</h4>
            <p>Illuminated warm amber-gold ring displaying 72% completion with live status: "Barista is pulling espresso shots".</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num" style="background:#FF9A3C; color:#110C09;">3</div>
          <div class="callout-text">
            <h4>Digital Counter Pickup Ticket #42</h4>
            <p>Perforated digital pass showing bold order number #42, "Pickup at Barista Bar 1", and high-contrast scannable QR code.</p>
          </div>
        </div>

        <div class="callout-row">
          <div class="callout-num" style="background:#FF9A3C; color:#110C09;">4</div>
          <div class="callout-text">
            <h4>Official 'Add to Apple / Google Wallet' Pass</h4>
            <p>1-tap pass storage for Apple Watch and Lock Screen notifications as the customer walks toward the cafe.</p>
          </div>
        </div>
      </div>

      <div class="swatch-row">
        <div class="swatch-chip" style="background:#110C09; border:1px solid #332319;"><span>Obsidian Dark</span><small>#110C09</small></div>
        <div class="swatch-chip" style="background:#FF9A3C; color:#110C09;"><span>Amber Neon</span><small>#FF9A3C</small></div>
        <div class="swatch-chip" style="background:#00E676; color:#000;"><span>Live Pulse</span><small>#00E676</small></div>
      </div>
    </div>
  </div>

  <div class="bottom-footer">
    <span>Velvet Roast · Screen 03: Live Brew Tracker & QR Pass</span>
    <span>Slide 4 of 5</span>
  </div>
</div>


<!-- ═════════════════════════════════════════════════════════════
     SLIDE 5: CODE TOKENS & IMPLEMENTATION ROADMAP
═════════════════════════════════════════════════════════════ -->
<div class="slide">
  <div class="top-header">
    <div>
      <div class="header-brand">
        🛠️ 04 · PRODUCTION DESIGN SYSTEM TOKENS & ROADMAP
        <span class="header-tag" style="background:#20140D;">Ready to Build</span>
      </div>
      <div class="header-sub">Direct token definitions for mobile-app/src/theme/index.ts and architecture migration in F:\\samad\\cofee-shope.</div>
    </div>
    <div class="meta-tag">REACT NATIVE EXPO + TAILWIND</div>
  </div>

  <div style="display:grid; grid-template-columns:1fr 1fr; gap:6mm; height:calc(100% - 22mm); align-items:stretch;">
    <!-- Code Box (Left) -->
    <div style="background:#120D0A; border-radius:10px; padding:4mm; color:#EBDCD0; font-family:monospace; font-size:6px; line-height:1.45; border:1px solid #33231A; overflow:hidden;">
      <div style="color:#FF9A3C; font-weight:800; font-size:7px; margin-bottom:2mm;">// mobile-app/src/theme/index.ts (Velvet Roast Tokens)</div>
      
      <span style="color:#C68642;">export const colors = {{</span><br/>
      &nbsp;&nbsp;bg: <span style="color:#78C09B;">'#FAF7F2'</span>, <span style="color:#8C7565;">// Warm oat foam background</span><br/>
      &nbsp;&nbsp;surface: <span style="color:#78C09B;">'#FFFFFF'</span>,<br/>
      &nbsp;&nbsp;surfaceTint: <span style="color:#78C09B;">'#F6EFE7'</span>,<br/>
      &nbsp;&nbsp;ink: <span style="color:#78C09B;">'#20140D'</span>, <span style="color:#8C7565;">// Deep espresso dark</span><br/>
      &nbsp;&nbsp;textSecondary: <span style="color:#78C09B;">'#6C594C'</span>,<br/>
      &nbsp;&nbsp;muted: <span style="color:#78C09B;">'#9C8779'</span>,<br/>
      &nbsp;&nbsp;primary: <span style="color:#78C09B;">'#20140D'</span>, <span style="color:#8C7565;">// Primary button</span><br/>
      &nbsp;&nbsp;primaryDark: <span style="color:#78C09B;">'#110A06'</span>,<br/>
      &nbsp;&nbsp;primaryTint: <span style="color:#78C09B;">'#EFE6DD'</span>,<br/>
      &nbsp;&nbsp;accent: <span style="color:#78C09B;">'#C68642'</span>, <span style="color:#8C7565;">// Caramel gold glow</span><br/>
      &nbsp;&nbsp;accentTint: <span style="color:#78C09B;">'#FDF3E7'</span>,<br/>
      &nbsp;&nbsp;success: <span style="color:#78C09B;">'#2D6A4F'</span>, <span style="color:#8C7565;">// Brew complete green</span><br/>
      &nbsp;&nbsp;successBg: <span style="color:#78C09B;">'#EBF3EE'</span>,<br/>
      &nbsp;&nbsp;line: <span style="color:#78C09B;">'#EAE0D6'</span>,<br/>
      &nbsp;&nbsp;lineSoft: <span style="color:#78C09B;">'#F2EAE1'</span>,<br/>
      <span style="color:#C68642;">}};</span><br/><br/>
      
      <span style="color:#C68642;">export const radius = {{</span><br/>
      &nbsp;&nbsp;sm: <span style="color:#FF9A3C;">6</span>,<br/>
      &nbsp;&nbsp;md: <span style="color:#FF9A3C;">12</span>, <span style="color:#8C7565;">// Bento card radius</span><br/>
      &nbsp;&nbsp;lg: <span style="color:#FF9A3C;">18</span>,<br/>
      &nbsp;&nbsp;xl: <span style="color:#FF9A3C;">26</span>, <span style="color:#8C7565;">// Floating dock</span><br/>
      &nbsp;&nbsp;full: <span style="color:#FF9A3C;">9999</span>, <span style="color:#8C7565;">// Pills & badges</span><br/>
      <span style="color:#C68642;">}};</span>
    </div>

    <!-- Migration Plan (Right) -->
    <div style="display:flex; flex-direction:column; gap:3mm;">
      <div class="card-box">
        <div style="font-size:7.5px; font-weight:800; color:#1A120B;">1. Mobile App Implementation</div>
        <p style="font-size:6.5px; line-height:1.5; color:#6C594C; margin-top:1mm;">
          • Replace `mobile-app/src/theme/index.ts` with the Velvet Roast palette.<br/>
          • Build `DrinkCustomizerModal.tsx` for size, milk, and sweetness controls.<br/>
          • Update `HomeScreen.tsx` to render the "Your Morning Usual" Bento card.<br/>
          • Add floating frosted bottom navigation dock with glassmorphism blur.
        </p>
      </div>

      <div class="card-box">
        <div style="font-size:7.5px; font-weight:800; color:#1A120B;">2. Backend Models & API</div>
        <p style="font-size:6.5px; line-height:1.5; color:#6C594C; margin-top:1mm;">
          • In `backend/products/models.py`: Add `ProductOption` (Size: S/R/L, Milk: Oat/Almond, Sugar: 0-100%).<br/>
          • In `backend/orders/models.py`: Add `fulfillment_mode` (pickup, dine_in, courier).<br/>
          • Seed initial specialty drinks: Spanish Latte, Cortado, Nitro Cold Brew.
        </p>
      </div>

      <div class="card-box">
        <div style="font-size:7.5px; font-weight:800; color:#1A120B;">3. Web Barista KDS Screen</div>
        <p style="font-size:6.5px; line-height:1.5; color:#6C594C; margin-top:1mm;">
          • Mountable tablet screen for espresso baristas showing live queue tickets with custom tags.<br/>
          • 1-click "Mark Ready" sends instant push notification and WhatsApp pickup alert.
        </p>
      </div>
    </div>
  </div>

  <div class="bottom-footer">
    <span>Velvet Roast · Implementation Blueprint</span>
    <span>Slide 5 of 5</span>
  </div>
</div>

</body>
</html>
"""

def generate_pdf():
    html_file = os.path.abspath("docs/coffee-shop-luxury-mobile-ui.html")
    pdf_file_ecom = os.path.abspath("docs/coffee-shop-luxury-mobile-ui.pdf")
    pdf_file_coffee = os.path.abspath(r"F:\samad\cofee-shope\docs\coffee-shop-luxury-mobile-ui.pdf")
    pdf_file_brain = os.path.abspath(r"C:\Users\THINKBOOK\.gemini\antigravity\brain\fd536638-a1fb-49f9-a253-9b4930fbc30d\coffee-shop-luxury-mobile-ui.pdf")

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

    print("Running headless Chrome print-to-pdf for luxury UI PDF...")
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

    return True

if __name__ == "__main__":
    generate_pdf()
