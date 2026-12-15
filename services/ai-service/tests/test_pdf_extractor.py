from unittest.mock import patch

import pytest
import fitz

from app.services.pdf_extractor import PdfExtractor, PdfExtractionError


def _make_pdf_bytes(text: str = "Sample transaction 14/03/2024 IDR 100,000") -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 100), text)
    return doc.tobytes()


def _make_empty_pdf_bytes() -> bytes:
    doc = fitz.open()
    doc.new_page()
    return doc.tobytes()


class TestPdfExtractor:
    def setup_method(self):
        self.extractor = PdfExtractor()

    def test_extract_single_page_returns_text_and_page_count(self):
        pdf_bytes = _make_pdf_bytes("TRANSFER GOFOOD 85000")
        text, pages = self.extractor.extract(pdf_bytes)
        assert pages == 1
        assert "TRANSFER GOFOOD" in text

    def test_extract_multi_page_includes_page_markers(self):
        doc = fitz.open()
        for i in range(3):
            page = doc.new_page()
            page.insert_text((50, 100), f"Page {i + 1} content")
        pdf_bytes = doc.tobytes()

        text, pages = self.extractor.extract(pdf_bytes)
        assert pages == 3
        assert "--- PAGE 1 ---" in text
        assert "--- PAGE 2 ---" in text
        assert "--- PAGE 3 ---" in text

    def test_extract_empty_pdf_returns_empty_text(self):
        pdf_bytes = _make_empty_pdf_bytes()
        text, pages = self.extractor.extract(pdf_bytes)
        assert pages == 1
        assert isinstance(text, str)

    def test_extract_corrupted_bytes_raises_extraction_error(self):
        with pytest.raises(PdfExtractionError, match="Failed to open PDF"):
            self.extractor.extract(b"not a pdf at all")


# ── PF-158 STEP 17: password-protected PDFs and a page that cannot be read ──────

def _make_encrypted_pdf_bytes(password: str, text: str = "TRANSFER GOFOOD 85000") -> bytes:
    doc = fitz.open()
    doc.new_page().insert_text((50, 100), text)
    return doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, user_pw=password, owner_pw=password + "-owner")


class TestPdfExtractorPasswords:
    def setup_method(self):
        self.extractor = PdfExtractor()

    def test_extract_protected_pdf_without_a_password_asks_for_one(self):
        with pytest.raises(PdfExtractionError, match="password-protected"):
            self.extractor.extract(_make_encrypted_pdf_bytes("s3cret"))

    def test_extract_protected_pdf_with_a_blank_password_asks_for_one(self):
        with pytest.raises(PdfExtractionError, match="password-protected"):
            self.extractor.extract(_make_encrypted_pdf_bytes("s3cret"), password="")

    def test_extract_protected_pdf_with_the_wrong_password_is_rejected(self):
        with pytest.raises(PdfExtractionError, match="Wrong password"):
            self.extractor.extract(_make_encrypted_pdf_bytes("s3cret"), password="not-it")

    def test_extract_protected_pdf_with_the_right_password_returns_its_text(self):
        text, pages = self.extractor.extract(_make_encrypted_pdf_bytes("s3cret"), password="s3cret")

        assert pages == 1
        assert "TRANSFER GOFOOD 85000" in text

    def test_extract_unprotected_pdf_ignores_a_supplied_password(self):
        text, pages = self.extractor.extract(_make_pdf_bytes("TRANSFER GOFOOD 85000"), password="unused")

        assert pages == 1
        assert "TRANSFER GOFOOD 85000" in text

    def test_error_text_never_contains_the_password(self):
        with pytest.raises(PdfExtractionError) as caught:
            self.extractor.extract(_make_encrypted_pdf_bytes("s3cret"), password="guess-123")

        assert "guess-123" not in str(caught.value)


class _Page:
    def __init__(self, text=None, error=None):
        self._text, self._error = text, error

    def get_text(self):
        if self._error is not None:
            raise self._error
        return self._text


class _Doc:
    needs_pass = False

    def __init__(self, pages):
        self._pages, self.closed = pages, False

    def __iter__(self):
        return iter(self._pages)

    def close(self):
        self.closed = True


def test_extract_marks_an_unreadable_page_and_keeps_the_rest(caplog):
    doc = _Doc([_Page("  first page  "), _Page(error=RuntimeError("broken font table")), _Page("third page")])

    with patch("app.services.pdf_extractor.fitz.open", return_value=doc):
        with caplog.at_level("WARNING", logger="app.services.pdf_extractor"):
            text, pages = PdfExtractor().extract(b"%PDF-fake")

    assert pages == 3
    assert text == (
        "--- PAGE 1 ---\nfirst page\n\n"
        "--- PAGE 2 --- [extraction failed]\n\n"
        "--- PAGE 3 ---\nthird page"
    )
    assert "Failed to extract text from page 2" in caplog.text
    assert doc.closed is True
