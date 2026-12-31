"""Generate low-fidelity SVG wireframes for OpenWord. Usage: npm run wireframes  (stdlib only, no installs)"""
import sys
from pathlib import Path
from xml.sax.saxutils import escape

W, H = 360, 740
INK, MID, LIGHT, FILL = "#333", "#888", "#ccc", "#f2f2f2"
FONT = "font-family='Helvetica, Arial, sans-serif'"


class Screen:
    def __init__(self, title):
        self.title = title
        self.parts = []
        self.notes = []  # (y, text) callouts on the right

    def rect(self, x, y, w, h, fill="#fff", stroke=LIGHT, r=10, dash=False):
        d = " stroke-dasharray='5 4'" if dash else ""
        self.parts.append(f"<rect x='{x}' y='{y}' width='{w}' height='{h}' rx='{r}' fill='{fill}' stroke='{stroke}' stroke-width='1.5'{d}/>")

    def text(self, x, y, s, size=13, color=INK, weight="normal", anchor="start", italic=False):
        st = " font-style='italic'" if italic else ""
        self.parts.append(f"<text x='{x}' y='{y}' {FONT} font-size='{size}' fill='{color}' font-weight='{weight}' text-anchor='{anchor}'{st}>{escape(s)}</text>")

    def circle(self, x, y, r=8, fill="none"):
        self.parts.append(f"<circle cx='{x}' cy='{y}' r='{r}' fill='{fill}' stroke='{MID}' stroke-width='1.5'/>")

    def line(self, x1, y1, x2, y2, color=LIGHT):
        self.parts.append(f"<line x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}' stroke='{color}' stroke-width='1.5'/>")

    def button(self, x, y, w, h, label, primary=False):
        self.rect(x, y, w, h, fill=INK if primary else "#fff", stroke=INK if primary else LIGHT, r=10)
        self.text(x + w / 2, y + h / 2 + 5, label, 14, "#fff" if primary else INK, "bold", "middle")

    def chip(self, x, y, label, active=False):
        w = 14 + len(label) * 7.2
        self.rect(x, y, w, 26, fill=INK if active else FILL, stroke=INK if active else FILL, r=13)
        self.text(x + w / 2, y + 17, label, 11, "#fff" if active else INK, "bold" if active else "normal", "middle")
        return w

    def note(self, y, s):
        self.notes.append((y, s))

    def tabs(self, active):
        self.line(0, H - 60, W, H - 60)
        for i, name in enumerate(["Today", "Carecell", "Plan"]):
            cx = W / 6 * (2 * i + 1)
            on = name == active
            self.rect(cx - 11, H - 50, 22, 18, fill=INK if on else "none", stroke=INK if on else MID, r=4)
            self.text(cx, H - 18, name, 11, INK if on else MID, "bold" if on else "normal", "middle")

    def svg(self):
        pad, note_w = 30, 250 if self.notes else 0
        total_w = W + pad * 2 + note_w
        out = [f"<svg xmlns='http://www.w3.org/2000/svg' width='{total_w}' height='{H + 90}' viewBox='0 0 {total_w} {H + 90}'>",
               f"<rect width='100%' height='100%' fill='#fafafa'/>",
               f"<text x='{pad}' y='34' {FONT} font-size='18' font-weight='bold' fill='{INK}'>{escape(self.title)}</text>",
               f"<g transform='translate({pad},55)'>",
               f"<rect x='0' y='0' width='{W}' height='{H}' rx='28' fill='#fff' stroke='{INK}' stroke-width='2'/>",
               f"<clipPath id='c'><rect width='{W}' height='{H}' rx='28'/></clipPath><g clip-path='url(#c)'>",
               *self.parts, "</g>"]
        for i, (y, s) in enumerate(self.notes, 1):
            nx = W + 24
            out.append(f"<line x1='{W - 6}' y1='{y}' x2='{nx}' y2='{y}' stroke='#d33' stroke-width='1' stroke-dasharray='3 3'/>")
            out.append(f"<circle cx='{nx + 10}' cy='{y}' r='10' fill='#d33'/>")
            out.append(f"<text x='{nx + 10}' y='{y + 4}' {FONT} font-size='11' font-weight='bold' fill='#fff' text-anchor='middle'>{i}</text>")
            for j, chunk in enumerate(wrap(s, 30)):
                out.append(f"<text x='{nx + 26}' y='{y + 4 + j * 15}' {FONT} font-size='12' fill='{INK}'>{escape(chunk)}</text>")
        out.append("</g></svg>")
        return "\n".join(out)


def wrap(s, n):
    words, lines, cur = s.split(), [], ""
    for w in words:
        if len(cur) + len(w) + 1 > n:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    return lines + [cur]


def sign_in():
    s = Screen("1 · Sign in")
    s.rect(150, 210, 60, 60, fill=FILL, r=14)
    s.text(180, 246, "icon", 11, MID, anchor="middle")
    s.text(180, 310, "OpenWord", 28, INK, "bold", "middle")
    s.text(180, 336, "Read your physical Bible. Together.", 13, MID, anchor="middle")
    s.rect(24, 380, 18, 18, r=3, stroke=INK)
    s.text(52, 394, "I confirm I am 18 years or older", 13)
    s.note(389, "Must be ticked before either sign-in button works (18+ only)")
    s.rect(24, 418, 312, 48, fill=INK, stroke=INK)
    s.text(180, 447, "  Continue with Apple", 14, "#fff", "bold", "middle")
    s.note(442, "Apple button: iPhone only")
    s.button(24, 478, 312, 48, "G  Continue with Google")
    s.note(502, "Google: Android + iPhone")
    s.text(180, 556, "We only use your name and email to set up", 11, MID, anchor="middle")
    s.text(180, 571, "your account and show your name to your Carecell.", 11, MID, anchor="middle")
    return s


def today():
    s = Screen("2 · Today")
    s.rect(110, 70, 140, 34, fill=FILL, stroke=FILL, r=17)
    s.rect(113, 73, 66, 28, r=14, stroke="#fff")
    s.text(146, 92, "Today", 12, INK, "bold", "middle")
    s.text(214, 92, "Yesterday", 12, MID, anchor="middle")
    s.note(87, "Switch to check in for yesterday if you missed it")
    s.text(180, 140, "JAN 1 · 2027", 12, MID, "bold", "middle")
    s.text(180, 166, "Open your Bible to", 16, INK, anchor="middle")
    s.rect(24, 186, 312, 130)
    s.text(180, 252, "Gen. 1-3", 32, INK, "bold", "middle")
    s.text(180, 284, "Read from your physical Bible, then check in below.", 11, MID, anchor="middle")
    s.note(251, "Today's passage from the yearly plan (no Bible text in the app)")
    s.rect(24, 334, 312, 44)
    s.text(40, 361, "Optional 1-sentence reflection...", 13, MID)
    s.note(356, "Max 140 chars, shown to your Carecell")
    s.button(24, 394, 312, 50, "Mark as Read", primary=True)
    s.note(419, "Works offline: queued and synced when back online")
    s.text(180, 474, "12 of 365 days completed · 12-day streak", 12, MID, anchor="middle")
    s.tabs("Today")
    return s


def carecell():
    s = Screen("3 · Carecell")
    s.text(20, 44, "CARECELL GROUP · LEADER", 10, MID, "bold")
    s.text(270, 44, "Manage", 12, INK, "bold")
    s.text(322, 44, "Leave", 12, MID)
    s.note(40, "Manage: rename group, remove members (leaders only)")
    s.text(20, 76, "Youth Group", 26, INK, "bold")
    s.text(20, 100, "Join Code: K7P2QX · 3/5 read today", 12, MID)
    s.note(96, "Share this code to invite people")
    rows = [("Ravi (You) · Leader", False, "Not checked in yet", False),
            ("Priya", True, "\u201cIn the beginning God...\u201d", True),
            ("Arun", True, "", True),
            ("Sneha", False, "Not checked in yet", True),
            ("David", True, "\u201cLight before the sun.\u201d", True)]
    y = 118
    for name, done, sub, enc in rows:
        s.rect(20, y, 320, 60)
        if done:
            s.text(32, y + 27, "\u2713", 15, INK, "bold")
        else:
            s.circle(38, y + 22, 6)
        s.text(52, y + 27, name, 14, INK, "bold")
        if sub:
            s.text(32, y + 46, sub, 11, MID, italic=sub.startswith("\u201c"))
        if enc:
            s.rect(250, y + 16, 80, 28, fill=FILL, stroke=FILL, r=14)
            s.text(290, y + 34, "Encourage", 11, INK, "bold", "middle")
        y += 70
    s.note(160, "\u2713 = read today; note = their reflection")
    s.note(204, "Encourage: one push per person per day")
    s.button(20, y + 4, 150, 38, "+ Invite Member")
    s.button(180, y + 4, 160, 38, "+ Join / New Group")
    s.note(y + 23, "Opens Join / Create screen")
    s.tabs("Carecell")
    return s


def join_create():
    s = Screen("4 · Join or create a Carecell")
    s.text(20, 44, "CARECELL GROUP", 10, MID, "bold")
    s.text(312, 44, "Back", 12, MID)
    s.text(20, 78, "Read Together", 26, INK, "bold")
    s.text(20, 102, "Enter your Carecell leader's 6-character code", 12, MID)
    s.text(20, 117, "or start a group for your Carecell.", 12, MID)
    s.rect(20, 130, 320, 46)
    s.text(36, 158, "Enter 6-character code (e.g. K7P2QX)", 13, MID)
    s.note(153, "Code check happens on the server; unknown code shows \u201cNot found\u201d")
    s.button(20, 188, 320, 48, "Join Carecell", primary=True)
    s.text(180, 272, "\u2014 or start a new one \u2014", 12, MID, anchor="middle")
    s.rect(20, 294, 320, 46)
    s.text(36, 322, "Carecell Name (e.g. Youth Group)", 13, MID)
    s.button(20, 352, 320, 48, "Create Carecell")
    s.note(376, "Creator becomes leader; server generates the join code")
    s.tabs("Carecell")
    return s


def plan():
    s = Screen("5 · Plan")
    s.text(20, 52, "2027 Reading Plan", 22, INK, "bold")
    s.text(292, 52, "Settings", 12, MID)
    s.note(48, "Opens settings panel (screen 6)")
    s.rect(20, 68, 190, 26, fill=FILL, stroke=FILL, r=13)
    s.text(115, 85, "12 of 365 · 12-day streak", 11, INK, anchor="middle")
    s.rect(218, 68, 122, 26, r=13)
    s.text(279, 85, "Reminder: 7:00 AM", 11, INK, "bold", "middle")
    x = 20
    for i, m in enumerate(["All", "Jan", "Feb", "Mar", "Apr", "May"]):
        x += s.chip(x, 108, m, active=(m == "Jan")) + 6
    s.note(121, "Month filter")
    y = 148
    for i, (d, ref) in enumerate([("Jan 1", "Gen. 1-3"), ("Jan 2", "Gen. 4-7"), ("Jan 3", "Gen. 8-11"),
                                  ("Jan 4", "Gen. 12-15"), ("Jan 5", "Gen. 16-18"), ("Jan 6", "Gen. 19-21"),
                                  ("Jan 7", "Gen. 22-24")]):
        s.rect(20, y, 320, 56, stroke=INK if i == 0 else LIGHT)
        s.circle(44, y + 28, 11)
        s.text(66, y + 22, d, 11, MID)
        s.text(66, y + 42, ref, 15, INK if i == 0 else MID, "bold")
        y += 64
    s.note(176, "Tap circle to mark any past day; future days are greyed out")
    s.tabs("Plan")
    return s


def settings():
    s = Screen("6 · Plan \u2192 Settings")
    s.text(20, 52, "2027 Reading Plan", 22, INK, "bold")
    s.text(302, 52, "Close", 12, INK, "bold")
    s.rect(20, 76, 320, 300)
    s.text(36, 104, "Daily Reading Reminder", 14, INK, "bold")
    x, y = 36, 118
    for p in ["Off", "6:00 AM", "7:00 AM", "8:30 AM", "8:00 PM", "9:30 PM"]:
        w = 14 + len(p) * 7.2
        if x + w > 330:
            x, y = 36, y + 34
        s.chip(x, y, p, active=(p == "7:00 AM"))
        x += w + 6
    s.note(135, "Reminder is scheduled on the phone; no server needed")
    s.button(36, 200, 288, 42, "Sign Out")
    s.button(36, 252, 288, 42, "Privacy Policy")
    s.rect(36, 304, 288, 42, stroke="#d33")
    s.text(180, 330, "Delete Account", 14, "#d33", "bold", "middle")
    s.note(325, "Asks to confirm, then deletes all data (and revokes Apple sign-in)")
    s.tabs("Plan")
    return s


if __name__ == "__main__":
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for name, fn in [("1-sign-in", sign_in), ("2-today", today), ("3-carecell", carecell),
                     ("4-join-create", join_create), ("5-plan", plan), ("6-settings", settings)]:
        (out / f"{name}.svg").write_text(fn().svg())
        print(name)
