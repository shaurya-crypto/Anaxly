import json
import os
import re
import unicodedata
from pathlib import Path

import pypdfium2 as pdfium


ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT_DIR / "public"
OUTPUT_DIR = PUBLIC_DIR / "textbook-pages"
CLASS_ROOTS = ("9", "10", "11", "12")


def clean_extracted_text(raw: str) -> str:
    if not raw:
        return ""
    text = unicodedata.normalize("NFC", raw)
    # Strip PUA glyphs that occasionally appear in legacy math fonts while keeping standard Unicode
    text = re.sub(r"[\uE000-\uF8FF]", "", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = []
    for line in text.split("\n"):
        collapsed = re.sub(r"[ \t]+", " ", line).strip()
        if collapsed:
            lines.append(collapsed)
    return "\n".join(lines)


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    pdf_files: list[Path] = []
    for root in CLASS_ROOTS:
        root_dir = PUBLIC_DIR / root
        if not root_dir.exists():
            continue
        for p in sorted(root_dir.rglob("*.pdf")):
            if "syllabus" in p.name.lower():
                continue
            pdf_files.append(p)

    processed = 0
    failed: list[tuple[str, str]] = []
    total_bytes = 0

    for pdf_path in pdf_files:
        stem = re.sub(r"\s*\(\d+\)", "", pdf_path.stem).strip().lower()
        out_name = f"{stem}.json"
        out_path = OUTPUT_DIR / out_name
        try:
            doc = pdfium.PdfDocument(str(pdf_path))
            pages = []
            for idx in range(len(doc)):
                textpage = doc[idx].get_textpage()
                raw_text = textpage.get_text_range()
                textpage.close()
                pages.append({
                    "page": idx + 1,
                    "text": clean_extracted_text(raw_text),
                })
            payload = {
                "file": f"{stem}.pdf",
                "totalPages": len(doc),
                "pages": pages,
            }
            doc.close()
            serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
            out_path.write_text(serialized, encoding="utf-8")
            total_bytes += len(serialized.encode("utf-8"))
            processed += 1
        except Exception as exc:
            failed.append((str(pdf_path), str(exc)))

    print(f"Processed PDFs: {processed}")
    print(f"Failed PDFs: {len(failed)}")
    print(f"Total output size: {total_bytes / (1024 * 1024):.2f} MB")
    if failed:
        for fp, err in failed:
            print(f"  FAILED: {fp} -> {err}")


if __name__ == "__main__":
    main()
