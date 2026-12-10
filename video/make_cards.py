from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
BG = (10, 15, 20)
FG = (232, 238, 245)
MUT = (148, 163, 184)
ACC = (74, 222, 128)
WARN = (248, 113, 113)
CARD = (17, 24, 33)
BORD = (38, 52, 68)

SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANSB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

def font(path, size):
    return ImageFont.truetype(path, size)

def center(d, y, text, f, fill=FG):
    w = d.textlength(text, font=f)
    d.text(((W - w) / 2, y), text, font=f, fill=fill)
    return y + f.size

# Title card
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
center(d, 330, "Solana New-Pool Scout", font(SANSB, 96))
center(d, 470, "An autonomous agent that scouts new Solana pools", font(SANS, 40), MUT)
center(d, 525, "with CoinGecko onchain data", font(SANS, 40), MUT)
center(d, 640, "Transparent risk scores  ·  Sourced due-diligence memos  ·  Daily brief", font(SANS, 30), ACC)
center(d, 760, "Long Tail: AI Agents with CoinGecko Data  ·  Superteam Earn", font(SANS, 28), MUT)
img.save("video/title.png")

# Memo card (GHOSTPUP excerpt, verbatim fields from output/memos/ghostpup-TokenG.md)
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
d.rounded_rectangle([160, 90, W - 160, H - 90], radius=24, fill=CARD, outline=BORD, width=2)
x, y = 230, 150
d.text((x, y), "Due-diligence memo: GHOSTPUP (GHOSTPUP / SOL)", font=font(SANSB, 40), fill=FG); y += 70
d.text((x, y), "Safety score: 9/100 — High risk", font=font(SANSB, 36), fill=WARN); y += 60
d.text((x, y), "Verdict: Avoid. Honeypot flag present.", font=font(SANS, 32), fill=FG); y += 70
rows = [
    ("Liquidity (reserve)", "$310"),
    ("24h volume", "$125"),
    ("Holders", "4"),
    ("Top-10 holder share", "97.5%"),
    ("Mint authority renounced", "NO — still active"),
    ("Freeze authority renounced", "NO — still active"),
    ("Honeypot flag", "YES — flagged"),
    ("Market cap", "not reported by API"),
]
for k, v in rows:
    d.text((x, y), k, font=font(SANS, 30), fill=MUT)
    d.text((x + 640, y), v, font=font(MONO, 30), fill=FG)
    y += 48
y += 16
d.text((x, y), "Source: GET /onchain/networks/solana/tokens/{address}/info", font=font(MONO, 24), fill=ACC); y += 40
d.text((x, y), "Data provided by CoinGecko", font=font(SANS, 26), fill=MUT)
img.save("video/memo.png")

# End card
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
center(d, 300, "Solana New-Pool Scout", font(SANSB, 84))
center(d, 450, "github.com/mzyttkx/solana-new-pool-scout", font(MONO, 36), ACC)
center(d, 520, "Live demo: mzyttkx.github.io/solana-new-pool-scout", font(MONO, 36), ACC)
center(d, 640, "Open source · Zero dependencies · 22 passing tests", font(SANS, 32), MUT)
center(d, 730, "Data provided by CoinGecko", font(SANS, 30), MUT)
center(d, 800, "Built for the Long Tail hackathon on Superteam Earn", font(SANS, 28), MUT)
img.save("video/end.png")
print("cards done")
