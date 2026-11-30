"""English / Hebrew for messages the API sends to people.

The API's messages are English. When the caller asks for Hebrew with `Accept-Language`, the error handlers
look the English message up in HEBREW and send the Hebrew text instead. English output is never touched.
Only the first language tag is read, and the header text is never copied into any output or prompt.
"""

import re
from typing import Literal

Lang = Literal["en", "he"]

MAX_HEADER_CHARS = 200
_TAG = re.compile(r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*")
_ZERO_Q = re.compile(r"q\s*=\s*0(?:\.0{0,3})?\s*$", re.IGNORECASE)


def language(source) -> Lang:
    """`he` when the first tag of Accept-Language is Hebrew, otherwise `en`.

    `source` is a Request (anything with `.headers`), a header string, or None.
    """
    header = source if isinstance(source, str) or source is None else source.headers.get("accept-language")
    if not header or len(header) > MAX_HEADER_CHARS:
        return "en"
    first = header.split(",", 1)[0]
    tag, *params = (part.strip() for part in first.split(";"))
    if not _TAG.fullmatch(tag) or any(_ZERO_Q.fullmatch(p) for p in params):
        return "en"
    return "he" if tag.split("-", 1)[0].lower() == "he" else "en"


HEBREW: dict[str, str] = {
    # app/auth.py
    "Sign in required": "יש להיכנס כדי להמשיך",
    "Invalid or expired session": "ההתחברות אינה תקפה או שפג תוקפה",
    # app/main.py
    "Request too large": "הבקשה גדולה מדי",
    "Something went wrong. Please try again.": "משהו השתבש. אפשר לנסות שוב.",
    # app/routes/consultant.py
    "The design consultant is not available right now": "יועץ העיצוב אינו זמין כרגע",
    "Daily message limit reached. Please come back tomorrow.": "מכסת ההודעות היומית מוצתה. אפשר לחזור מחר.",
    "The design consultant could not answer. Please try again.": "יועץ העיצוב לא הצליח לענות. אפשר לנסות שוב.",
    # app/routes/design.py
    "This studio is not active": "הסטודיו הזה אינו פעיל",
    "Invalid input (selections): a room is not part of the saved plan": "הקלט אינו תקין (selections): אחד החדרים אינו חלק מהתוכנית השמורה",
    "The file is empty": "הקובץ ריק",
    "Images can be at most 5 MB": "גודל התמונה המרבי הוא 5 MB",
    "Only JPEG, PNG and WebP images are accepted": "אפשר להעלות רק תמונות מסוג JPEG, PNG או WebP",
    "This project has reached its limit of images": "הפרויקט הגיע למכסת התמונות שלו",
    "Image not found": "התמונה לא נמצאה",
    "Invalid input (items): an image is not part of this project": "הקלט אינו תקין (items): אחת התמונות אינה חלק מהפרויקט הזה",
    # app/routes/studios.py
    "You are not a member of an active studio with this id": "החשבון אינו משויך לסטודיו פעיל עם המזהה הזה",
    "You already own a studio": "לחשבון הזה כבר משויך סטודיו",
    "Studio not found": "הסטודיו לא נמצא",
    "Invitation not found": "ההזמנה לא נמצאה",
    "This invitation was already used": "ההזמנה הזו כבר נוצלה",
    # app/routes/projects.py
    "Project not found": "הפרויקט לא נמצא",
    "You have reached the number of projects allowed with this studio": "הושג מספר הפרויקטים המרבי בסטודיו הזה",
    "Plan version not found": "גרסת התוכנית לא נמצאה",
    "This project has reached its limit of saved versions": "הפרויקט הגיע למכסת הגרסאות השמורות שלו",
    "The plan was saved elsewhere at the same time. Please save again.": "התוכנית נשמרה במקום אחר באותו רגע. אפשר לשמור שוב.",
    # app/routes/detection.py
    "Item detection works on photos of items you own": "זיהוי פריטים פועל רק על תמונות של פריטים שכבר בבעלותך",
    "Your previous photo is still being analysed. Please wait for it to finish.": "התמונה הקודמת עדיין בניתוח. יש להמתין לסיום הניתוח.",
    "Many photos are being analysed right now. Please try again in a moment.": "יש עומס על ניתוח התמונות כרגע. אפשר לנסות שוב בעוד רגע.",
    "The photo could not be loaded right now. Please try again.": "לא ניתן לטעון את התמונה כרגע. אפשר לנסות שוב.",
    "Item detection is not available right now. Please try again later.": "זיהוי הפריטים אינו זמין כרגע. אפשר לנסות שוב מאוחר יותר.",
    "Invalid input (source_asset_id): the photo is not part of this project": "הקלט אינו תקין (source_asset_id): התמונה אינה חלק מהפרויקט הזה",
    "This project has reached its limit of owned items. Remove some, then try again.": "הפרויקט הגיע למכסת הפריטים שבבעלותך. אפשר להסיר כמה פריטים ולנסות שוב.",
    "Item not found": "הפריט לא נמצא",
    # app/detection/model.py (ImageError, sent as the detail of a 422)
    "This image is too large to analyse": "התמונה גדולה מדי לניתוח",
    "This image cannot be read": "לא ניתן לקרוא את התמונה",
}

# Messages built with an f-string. "{}" stands for one number; the Hebrew text keeps the same "{}".
TEMPLATES: dict[str, str] = {
    "The brief's existing items would pass {} characters. Shorten them, then try again.":
        "פריטי הבריף הקיימים יחרגו מ-{} תווים. אפשר לקצר אותם ולנסות שוב.",
}

VALIDATION_HEBREW = "הקלט אינו תקין. אפשר לבדוק את השדות ולנסות שוב."

_TEMPLATE_PATTERNS = [
    (re.compile("^" + r"(\d+)".join(re.escape(part) for part in english.split("{}")) + "$"), hebrew)
    for english, hebrew in TEMPLATES.items()
]


def translate(message: str, lang: Lang) -> str:
    """The Hebrew text for an English message, or the message itself when English or unknown."""
    if lang != "he":
        return message
    if message in HEBREW:
        return HEBREW[message]
    for pattern, hebrew in _TEMPLATE_PATTERNS:
        found = pattern.match(message)
        if found:
            return hebrew.format(found.group(1))
    return message


LANGUAGE_LINE: dict[Lang, str] = {
    "en": "\n\nWrite your answers in English. All the rules above still apply.",
    "he": "\n\nWrite your answers in Hebrew. All the rules above still apply.",
}
