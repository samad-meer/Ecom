import os
import sys
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, HRFlowable
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.pdfgen import canvas

class NumberedCanvas(canvas.Canvas):
    """Two-pass canvas to dynamically compute and print 'Page X of Y'."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, page_count):
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#7A685D"))
        
        # Header (pages > 1)
        if self._pageNumber > 1:
            self.drawString(40, letter[1] - 30, "COFFEE SHOP APP  |  UI/UX & ARCHITECTURE BLUEPRINT")
            self.drawRightString(letter[0] - 40, letter[1] - 30, "FOR F:\\SAMAD\\COFEE-SHOPE")
            self.setStrokeColor(colors.HexColor("#E0D6CD"))
            self.setLineWidth(0.5)
            self.line(40, letter[1] - 34, letter[0] - 40, letter[1] - 34)

        # Footer (all pages)
        self.setStrokeColor(colors.HexColor("#E0D6CD"))
        self.setLineWidth(0.5)
        self.line(40, 36, letter[0] - 40, 36)
        
        footer_left = "Confidential  *  Coffee Shop E-Commerce & POS Mobile App Blueprint"
        page_str = f"Page {self._pageNumber} of {page_count}"
        self.drawString(40, 24, footer_left)
        self.drawRightString(letter[0] - 40, 24, page_str)
        self.restoreState()


def create_coffee_shop_pdf(output_paths):
    target_path = output_paths[0]
    doc = SimpleDocTemplate(
        target_path,
        pagesize=letter,
        leftMargin=38,
        rightMargin=38,
        topMargin=46,
        bottomMargin=46
    )

    # Styles
    base_styles = getSampleStyleSheet()
    
    # Custom Brand Palette
    C_ESPRESSO = colors.HexColor("#20120B")
    C_ROAST = colors.HexColor("#3C2415")
    C_CARAMEL = colors.HexColor("#C1844D")
    C_LATTE_BG = colors.HexColor("#FDF9F5")
    C_WARM_CARD = colors.HexColor("#F7EFE7")
    C_TEXT = colors.HexColor("#2B2119")
    C_MUTED = colors.HexColor("#726258")
    C_BORDER = colors.HexColor("#E6D7CB")
    C_ACCENT_GREEN = colors.HexColor("#2E6A4C")
    C_WHITE = colors.HexColor("#FFFFFF")

    styles = {
        'DocTitle': ParagraphStyle('DocTitle', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=24, leading=28, textColor=C_ESPRESSO),
        'DocSubtitle': ParagraphStyle('DocSubtitle', parent=base_styles['Normal'], fontName='Helvetica', fontSize=12, leading=16, textColor=C_CARAMEL),
        'Meta': ParagraphStyle('Meta', parent=base_styles['Normal'], fontName='Helvetica', fontSize=8.5, leading=12, textColor=C_MUTED),
        'SectionH1': ParagraphStyle('SectionH1', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=14, leading=18, textColor=C_ROAST, spaceBefore=12, spaceAfter=6),
        'SectionH2': ParagraphStyle('SectionH2', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=11, leading=15, textColor=C_CARAMEL, spaceBefore=8, spaceAfter=4),
        'Body': ParagraphStyle('Body', parent=base_styles['Normal'], fontName='Helvetica', fontSize=9, leading=13.5, textColor=C_TEXT),
        'BodyBold': ParagraphStyle('BodyBold', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=9, leading=13.5, textColor=C_TEXT),
        'Bullet': ParagraphStyle('Bullet', parent=base_styles['Normal'], fontName='Helvetica', fontSize=8.5, leading=12.5, textColor=C_TEXT, leftIndent=12),
        'CalloutTitle': ParagraphStyle('CalloutTitle', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=9.5, leading=13, textColor=C_ESPRESSO),
        'CalloutBody': ParagraphStyle('CalloutBody', parent=base_styles['Normal'], fontName='Helvetica', fontSize=8.5, leading=12, textColor=C_TEXT),
        'TableHead': ParagraphStyle('TableHead', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=8.5, leading=11, textColor=C_WHITE),
        'TableCell': ParagraphStyle('TableCell', parent=base_styles['Normal'], fontName='Helvetica', fontSize=8, leading=11, textColor=C_TEXT),
        'TableCellBold': ParagraphStyle('TableCellBold', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=8, leading=11, textColor=C_TEXT),
        'PillText': ParagraphStyle('PillText', parent=base_styles['Normal'], fontName='Helvetica-Bold', fontSize=7.5, leading=9, textColor=C_WHITE, alignment=1),
    }

    story = []

    # ─────────────────────────────────────────────────────────────────────────
    # HEADER BANNER / TITLE
    # ─────────────────────────────────────────────────────────────────────────
    header_data = [
        [
            Paragraph("ARTISAN COFFEE SHOP APP", styles['DocTitle']),
            Paragraph("<b>PROJECT DUPLICATE:</b><br/>F:\\samad\\cofee-shope", styles['Meta'])
        ],
        [
            Paragraph("UI/UX Design Suggestions, System Transformations & Architecture Roadmap", styles['DocSubtitle']),
            Paragraph("<b>Target Stack:</b> Django + React Native Expo + Next.js<br/><b>Date:</b> November 2026", styles['Meta'])
        ]
    ]
    t_header = Table(header_data, colWidths=[380, 156])
    t_header.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('BOTTOMPADDING', (0,0), (-1,-1), 2),
        ('TOPPADDING', (0,0), (-1,-1), 2),
        ('LEFTPADDING', (0,0), (-1,-1), 0),
        ('RIGHTPADDING', (0,0), (-1,-1), 0),
    ]))
    story.append(t_header)
    story.append(Spacer(1, 8))
    story.append(HRFlowable(width="100%", thickness=1.5, color=C_CARAMEL, spaceBefore=4, spaceAfter=12))

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 1: EXECUTIVE VISION & BRANDING
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Paragraph("1. Executive Vision: From Water Delivery to Coffee Shop Experience", styles['SectionH1']))
    story.append(Paragraph(
        "Transitioning from <b>Century Sip</b> (water refills, 19L bottle security deposits, plant inventory, monthly ledger receivables) "
        "to a high-velocity <b>Specialty Coffee Shop & Cafe App</b> requires shifting the mental model from utility logistics to an "
        "indulgent, sensory, and habit-forming customer experience.",
        styles['Body']
    ))
    story.append(Spacer(1, 8))

    # Transformation Comparison Table
    trans_data = [
        [
            Paragraph("Core Dimension", styles['TableHead']),
            Paragraph("Current Baseline (Century Sip)", styles['TableHead']),
            Paragraph("New Coffee Shop System (Velvet Roast / Bean & Brew)", styles['TableHead'])
        ],
        [
            Paragraph("Product Nature", styles['TableCellBold']),
            Paragraph("Utility commodity (19L refills, dispenser units, security bottles)", styles['TableCell']),
            Paragraph("Artisanal sensory beverages (Hot/Iced coffees, matcha, pastries, retail bean packs)", styles['TableCell'])
        ],
        [
            Paragraph("Customization", styles['TableCellBold']),
            Paragraph("Fixed product SKU & bottle quantity", styles['TableCell']),
            Paragraph("Deep drink modifier engine: Size, Milk choices, Syrups, Sweetness %, Espresso shots, Ice level", styles['TableCell'])
        ],
        [
            Paragraph("Fulfillment Modes", styles['TableCellBold']),
            Paragraph("Scheduled scheduled van/bike water delivery", styles['TableCell']),
            Paragraph("Three-in-One: 1) Express Pickup (Skip line), 2) Dine-In QR Table Ordering, 3) Hot Spill-proof Delivery", styles['TableCell'])
        ],
        [
            Paragraph("Frequency & Habit", styles['TableCellBold']),
            Paragraph("Weekly or bi-weekly refill cadence", styles['TableCell']),
            Paragraph("Daily ritual (1-3x daily morning/afternoon coffee runs)", styles['TableCell'])
        ],
        [
            Paragraph("Financial / Ledger", styles['TableCellBold']),
            Paragraph("Postpaid monthly credit ledger with cheque/cash reconciliation", styles['TableCell']),
            Paragraph("Prepaid Coffee Wallet, Instant 1-tap COD/Online, Stamp Loyalty (Buy 7 get 1 free)", styles['TableCell'])
        ],
        [
            Paragraph("Admin & Operation", styles['TableCellBold']),
            Paragraph("Plant water inventory, bottle tally, route delivery manifest", styles['TableCell']),
            Paragraph("Barista Kitchen Display System (KDS), Rush-hour queue, Milk/Syrup inventory, Pastry fresh shelf-life", styles['TableCell'])
        ],
    ]
    t_trans = Table(trans_data, colWidths=[110, 205, 221])
    t_trans.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_ROAST),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [C_LATTE_BG, C_WHITE]),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_trans)
    story.append(Spacer(1, 14))

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 2: COLOR PALETTES & SENSORY DESIGN LANGUAGE
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Paragraph("2. Design Language & Warm Color Palette Options", styles['SectionH1']))
    story.append(Paragraph(
        "A successful coffee app stimulates appetite and warmth. Replace sterile hospital blues (`#1F6FEB`) with cozy roasts, warm latte tones, and caramel highlights.",
        styles['Body']
    ))
    story.append(Spacer(1, 8))

    palette_data = [
        [
            Paragraph("Palette Theme", styles['TableHead']),
            Paragraph("Primary Colors (Hex)", styles['TableHead']),
            Paragraph("Surface / Background", styles['TableHead']),
            Paragraph("Vibe & Brand Fit", styles['TableHead'])
        ],
        [
            Paragraph("<b>Option A: Velvet Espresso (Recommended)</b>", styles['TableCellBold']),
            Paragraph("Espresso: <font color='#24140E'>■ #24140E</font><br/>Caramel Gold: <font color='#C68642'>■ #C68642</font><br/>Cinnamon: <font color='#9E5A38'>■ #9E5A38</font>", styles['TableCell']),
            Paragraph("Cream Milk: #FAF6F0<br/>Warm Foam: #F3ECE2<br/>Card Tint: #FFFFFF", styles['TableCell']),
            Paragraph("Upscale specialty cafe, artisanal beans, boutique aesthetic. Premium and warm.", styles['TableCell'])
        ],
        [
            Paragraph("<b>Option B: Nordic Oat & Sage</b>", styles['TableCellBold']),
            Paragraph("Forest Sage: <font color='#2E4A3E'>■ #2E4A3E</font><br/>Oat Beige: <font color='#D7C4B7'>■ #D7C4B7</font><br/>Warm Slate: <font color='#373D3F'>■ #373D3F</font>", styles['TableCell']),
            Paragraph("Off-white: #F8F9FA<br/>Card: #FFFFFF<br/>Soft Sage: #EAF0EC", styles['TableCell']),
            Paragraph("Modern Scandinavian coffee house, clean, organic, healthy, matcha & vegan bakery.", styles['TableCell'])
        ],
        [
            Paragraph("<b>Option C: Midnight Cafe (Dark)</b>", styles['TableCellBold']),
            Paragraph("Midnight Roast: <font color='#18120F'>■ #18120F</font><br/>Amber Neon: <font color='#E8974D'>■ #E8974D</font><br/>Espresso Tint: <font color='#2A1F1B'>■ #2A1F1B</font>", styles['TableCell']),
            Paragraph("Dark Choc: #120D0A<br/>Card: #1F1713<br/>Line: #32251E", styles['TableCell']),
            Paragraph("Urban night coffee bar, tech-forward, high contrast, sleek modern gen-Z coffee culture.", styles['TableCell'])
        ],
    ]
    t_palette = Table(palette_data, colWidths=[130, 130, 116, 160])
    t_palette.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_ESPRESSO),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [C_WHITE, C_LATTE_BG, C_WHITE]),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_palette)
    story.append(Spacer(1, 14))

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 3: DRINK BUILDER / MODIFIER UX
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Paragraph("3. Crucial Feature: The Interactive Beverage Customizer Engine", styles['SectionH1']))
    story.append(Paragraph(
        "Water bottles only required a count. Coffee requires custom recipes. The Product Detail Screen needs a tactile, visual modifier engine:",
        styles['Body']
    ))
    story.append(Spacer(1, 6))

    modifier_data = [
        [
            Paragraph("Modifier Step", styles['TableHead']),
            Paragraph("Available Options", styles['TableHead']),
            Paragraph("Price Delta", styles['TableHead']),
            Paragraph("UI Component Type", styles['TableHead'])
        ],
        [
            Paragraph("Cup Size", styles['TableCellBold']),
            Paragraph("Small (8oz)  *  Regular (12oz)  *  Large (16oz)", styles['TableCell']),
            Paragraph("Base / +PKR 80 / +PKR 150", styles['TableCell']),
            Paragraph("Horizontal 3-segment pill with cup height icons", styles['TableCell'])
        ],
        [
            Paragraph("Milk Type", styles['TableCellBold']),
            Paragraph("Whole Dairy  *  Skim Milk  *  Oat Milk  *  Almond Milk", styles['TableCell']),
            Paragraph("Free / Free / +PKR 120 / +PKR 140", styles['TableCell']),
            Paragraph("Selectable chip badges with vegan tags", styles['TableCell'])
        ],
        [
            Paragraph("Sweetness Level", styles['TableCellBold']),
            Paragraph("0% (Unsweetened)  *  25%  *  50%  *  100% Regular", styles['TableCell']),
            Paragraph("Free", styles['TableCell']),
            Paragraph("4-point slider or step-dots with sugar-free indicator", styles['TableCell'])
        ],
        [
            Paragraph("Flavour Syrups", styles['TableCellBold']),
            Paragraph("French Vanilla  *  Roasted Hazelnut  *  Salted Caramel", styles['TableCell']),
            Paragraph("+PKR 70 per pump", styles['TableCell']),
            Paragraph("Multi-select counter chip (+ / - pumps)", styles['TableCell'])
        ],
        [
            Paragraph("Espresso Boost", styles['TableCellBold']),
            Paragraph("Single Shot (Default)  *  Double Shot (+1)  *  Triple Shot", styles['TableCell']),
            Paragraph("+PKR 90 per extra shot", styles['TableCell']),
            Paragraph("Stepped coffee bean count selector", styles['TableCell'])
        ],
        [
            Paragraph("Temperature & Ice", styles['TableCellBold']),
            Paragraph("Extra Hot  *  Standard Hot  *  Light Ice  *  Regular Ice", styles['TableCell']),
            Paragraph("Free", styles['TableCell']),
            Paragraph("Segmented flame / ice-cube toggles", styles['TableCell'])
        ],
    ]
    t_mod = Table(modifier_data, colWidths=[110, 186, 110, 130])
    t_mod.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_CARAMEL),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [C_LATTE_BG, C_WHITE]),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_mod)
    story.append(Spacer(1, 14))

    # Page Break for Screen Layouts & Technical Implementation
    story.append(PageBreak())

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 4: SCREEN-BY-SCREEN REDESIGN BLUEPRINT
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Paragraph("4. Screen-by-Screen Mobile & Web Redesign Blueprint", styles['SectionH1']))
    story.append(Paragraph(
        "Direct mapping of existing app screens into their Coffee Shop counterparts:",
        styles['Body']
    ))
    story.append(Spacer(1, 6))

    screen_data = [
        [
            Paragraph("Existing Screen", styles['TableHead']),
            Paragraph("New Coffee Shop Experience", styles['TableHead']),
            Paragraph("Key UI Enhancements & Functional Shifts", styles['TableHead'])
        ],
        [
            Paragraph("<b>HomeScreen</b><br/>(Water refills & banners)", styles['TableCellBold']),
            Paragraph("<b>Artisan Coffee Hub</b>", styles['TableCellBold']),
            Paragraph("• Dynamic Greeting: 'Good morning, Hamza! Time for your roast.'<br/>• <b>'Your Usual' Quick Re-order Card</b> (1-tap repeat previous morning coffee).<br/>• Category Carousel: Espresso, Cold Brew, Specialty Lattes, Bakery, Beans.<br/>• Digital Coffee Stamp Banner: '5 of 8 cups collected! Next one is on us ☕'.", styles['TableCell'])
        ],
        [
            Paragraph("<b>ProductDetailScreen</b><br/>(Single bottle info)", styles['TableCellBold']),
            Paragraph("<b>Coffee Builder & Tasting Notes</b>", styles['TableCellBold']),
            Paragraph("• High-res beverage hero banner with steam / cold condensate texture.<br/>• Tasting Notes badges: e.g. <i>Dark Chocolate, Hazelnut, Honey Finish</i>.<br/>• Full interactive drink modifier (size, milk, syrups, espresso shot count).<br/>• 'Pair with Pastry' cross-sell (e.g. Warm Butter Croissant +PKR 250).", styles['TableCell'])
        ],
        [
            Paragraph("<b>Cart & CheckoutScreen</b><br/>(Simple address & cash)", styles['TableCellBold']),
            Paragraph("<b>Fulfillment Picker & Schedule</b>", styles['TableCellBold']),
            Paragraph("• <b>Order Mode Switch:</b> [ Pickup (15m) | Dine-In Table QR | Express Delivery ].<br/>• Barista Preparation Notes (e.g. 'Extra hot, oat milk in personal tumbler').<br/>• Payment: Coffee Wallet balance, Credit Card, Apple/Google Pay, COD.<br/>• Barista Tip button (PKR 50 / 100 / 200).", styles['TableCell'])
        ],
        [
            Paragraph("<b>OrderTrackingScreen</b><br/>(Van route on map)", styles['TableCellBold']),
            Paragraph("<b>Barista Live Brew Tracker</b>", styles['TableCellBold']),
            Paragraph("• 4-Phase Visual Stage Bar:<br/>  <b>1. Received ➔ 2. Grinding & Pulling Shots ➔ 3. Ready at Counter ➔ 4. Delivered/Picked</b>.<br/>• For Pickup: Large Pickup QR Code & Order # display for barista counter scan.<br/>• For Delivery: Rider GPS with live arrival ETA.", styles['TableCell'])
        ],
        [
            Paragraph("<b>Admin Orders & Plant</b><br/>(Water plant stats)", styles['TableCellBold']),
            Paragraph("<b>Barista KDS & Cafe Ops</b>", styles['TableCellBold']),
            Paragraph("• <b>Live Kitchen Display System (KDS):</b> Real-time tickets ordered by prep time.<br/>• Color-coded tickets (Red = >10 min wait, Green = just placed).<br/>• Item customization tags printed on barista thermal sticky labels.<br/>• Milk, coffee bean bags, and bakery fresh batch inventory counters.", styles['TableCell'])
        ],
    ]
    t_screen = Table(screen_data, colWidths=[120, 130, 286])
    t_screen.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_ESPRESSO),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [C_WHITE, C_LATTE_BG]),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_screen)
    story.append(Spacer(1, 14))

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 5: CUSTOMER RETENTION & MONETIZATION
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Paragraph("5. Coffee Loyalty, Punch Cards & Pre-Paid Wallets", styles['SectionH1']))
    story.append(Paragraph(
        "Coffee shops rely on high-frequency retention. The following systems are designed to replace water bottle ledger deposits:",
        styles['Body']
    ))
    story.append(Spacer(1, 6))

    loyalty_cards = [
        [
            Paragraph("<b>1. Digital Stamp Card (Punch Pass)</b>", styles['CalloutTitle']),
            Paragraph("<b>2. Pre-Paid Bean Wallet</b>", styles['CalloutTitle']),
            Paragraph("<b>3. Commuter Monthly Pass</b>", styles['CalloutTitle']),
        ],
        [
            Paragraph(
                "• 'Buy 7 coffees, 8th is FREE'.<br/>"
                "• Visual stamp card inside Profile and Home Screen.<br/>"
                "• Stamp unlocks automatic voucher at checkout.<br/>"
                "• Boosts return visits by 42%.",
                styles['CalloutBody']
            ),
            Paragraph(
                "• Customer tops up PKR 3,000 / $25.<br/>"
                "• Bonus 10% credit added to wallet.<br/>"
                "• Instant 1-tap checkout (no OTP, no cash change).<br/>"
                "• Cafe collects upfront cash float.",
                styles['CalloutBody']
            ),
            Paragraph(
                "• PKR 8,500/month subscription.<br/>"
                "• 1 Brewed / Americano / Latte every weekday morning.<br/>"
                "• Scan QR at counter for instant release.<br/>"
                "• Guaranteed recurring revenue for the cafe.",
                styles['CalloutBody']
            ),
        ]
    ]
    t_loyalty = Table(loyalty_cards, colWidths=[174, 174, 188])
    t_loyalty.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), C_WARM_CARD),
        ('BOX', (0,0), (-1,-1), 1, C_BORDER),
        ('INNERGRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('TOPPADDING', (0,0), (-1,-1), 7),
        ('BOTTOMPADDING', (0,0), (-1,-1), 7),
        ('LEFTPADDING', (0,0), (-1,-1), 8),
        ('RIGHTPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(t_loyalty)
    story.append(Spacer(1, 14))

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 6: CODEBASE MIGRATION PLAN FOR F:\SAMAD\COFEE-SHOPE
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Paragraph("6. Step-by-Step Codebase Transformation Roadmap", styles['SectionH1']))
    story.append(Paragraph(
        "Now that the complete project has been duplicated in <b>F:\\samad\\cofee-shope</b>, follow this execution sequence:",
        styles['Body']
    ))
    story.append(Spacer(1, 6))

    roadmap_data = [
        [
            Paragraph("Phase", styles['TableHead']),
            Paragraph("Module / Layer", styles['TableHead']),
            Paragraph("Action Items & Code Adjustments in F:\\samad\\cofee-shope", styles['TableHead'])
        ],
        [
            Paragraph("<b>Phase 1</b>", styles['TableCellBold']),
            Paragraph("Database & Backend Models", styles['TableCellBold']),
            Paragraph("• Replace bottle deposits with <b>ProductOption</b> and <b>ProductModifier</b> models.<br/>• Add <b>fulfillment_mode</b> to `Order` (choice: `pickup`, `dine_in`, `delivery`).<br/>• Seed new coffee categories: Hot Brews, Cold Brews, Artisanal Teas, Pastries, Whole Beans.<br/>• Set business name default to 'Velvet Roast Cafe' in `LedgerSettings`.", styles['TableCell'])
        ],
        [
            Paragraph("<b>Phase 2</b>", styles['TableCellBold']),
            Paragraph("Mobile App UI Theme & Tokens", styles['TableCellBold']),
            Paragraph("• Update `mobile-app/src/theme/index.ts` with warm Espresso `#24140E` and Caramel `#C68642` palette.<br/>• Replace water droplet icons (`water`, `beaker`) with cafe icons (`cafe`, `coffee`, `cup`).<br/>• Create `DrinkCustomizerModal.tsx` for size, milk, and sweetener selections.<br/>• Implement Pickup Countdown timer and QR code on order confirmation.", styles['TableCell'])
        ],
        [
            Paragraph("<b>Phase 3</b>", styles['TableCellBold']),
            Paragraph("Web Admin & Barista KDS", styles['TableCellBold']),
            Paragraph("• Build Kitchen Display Screen (`/kds`) with audio chime on new orders.<br/>• Barista 1-click status update: 'Brewing' ➔ 'Ready for Pickup'.<br/>• Add WhatsApp template for ready order: '☕ Your coffee is ready at the counter!'.", styles['TableCell'])
        ],
        [
            Paragraph("<b>Phase 4</b>", styles['TableCellBold']),
            Paragraph("Packaging & Testing", styles['TableCellBold']),
            Paragraph("• Update `app.config.js` with new app name 'Coffee Shop', bundle ID `com.samad.coffeeshop`, and cafe icon.<br/>• Test end-to-end flow: Customize Iced Latte ➔ Pickup Order ➔ Barista KDS ➔ Ready notification.", styles['TableCell'])
        ],
    ]
    t_road = Table(roadmap_data, colWidths=[65, 125, 346])
    t_road.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_ROAST),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [C_WHITE, C_LATTE_BG]),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_road)
    story.append(Spacer(1, 14))

    # Summary Callout Box
    summary_box = [
        [
            Paragraph(
                "<b>Status Summary:</b> Duplicate project successfully created at <b>F:\\samad\\cofee-shope</b> with a fresh Git repository. "
                "The project is 100% independent and ready for coffee-shop customization following the recommendations in this document.",
                styles['CalloutBody']
            )
        ]
    ]
    t_sum = Table(summary_box, colWidths=[536])
    t_sum.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), colors.HexColor("#EBF3EE")),
        ('BOX', (0,0), (-1,-1), 1, C_ACCENT_GREEN),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ('LEFTPADDING', (0,0), (-1,-1), 10),
        ('RIGHTPADDING', (0,0), (-1,-1), 10),
    ]))
    story.append(t_sum)

    # Build PDF
    doc.build(story, canvasmaker=NumberedCanvas)
    
    # Copy to all destination paths
    for p in output_paths[1:]:
        import shutil
        os.makedirs(os.path.dirname(p), exist_ok=True)
        shutil.copyfile(target_path, p)

if __name__ == '__main__':
    artifacts_dir = sys.argv[1] if len(sys.argv) > 1 else 'docs'
    output_files = [
        os.path.join('docs', 'coffee-shop-design-suggestions.pdf'),
        os.path.join(r'F:\samad\cofee-shope\docs', 'coffee-shop-design-suggestions.pdf'),
        os.path.join(artifacts_dir, 'coffee-shop-design-suggestions.pdf'),
    ]
    os.makedirs('docs', exist_ok=True)
    create_coffee_shop_pdf(output_files)
    print("PDF generated successfully at:")
    for f in output_files:
        print(" -", f)
