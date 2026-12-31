import hashlib
import re
from dataclasses import dataclass

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.models.incident import Incident

_UUID_RE = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I)
_HEX_RE = re.compile(r"\b0x[0-9a-f]+\b", re.I)
_TS_RE = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?")
_IP_RE = re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b")
_NUM_RE = re.compile(r"\b\d+\b")
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_log_text(error_type: str, message: str, stack_trace: str) -> str:
    """Strip dynamic noise (UUIDs, IPs, timestamps, hex pointers, numeric IDs) from logs."""
    combined = f"{error_type} {message} {stack_trace}"
    cleaned = _UUID_RE.sub("<UUID>", combined)
    cleaned = _TS_RE.sub("<TS>", cleaned)
    cleaned = _IP_RE.sub("<IP>", cleaned)
    cleaned = _HEX_RE.sub("<HEX>", cleaned)
    cleaned = _NUM_RE.sub("<NUM>", cleaned)
    cleaned = _WHITESPACE_RE.sub(" ", cleaned).strip().lower()
    return cleaned


def compute_fingerprint(service_name: str, normalized_text: str) -> str:
    raw = f"{service_name.lower()}::{normalized_text}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


@dataclass
class ClusterMatch:
    incident: Incident | None
    similarity: float
    normalized_text: str
    fingerprint: str


def find_matching_incident(
    service_name: str,
    error_type: str,
    message: str,
    stack_trace: str,
    candidates: list[Incident],
    threshold: float = 0.78,
) -> ClusterMatch:
    """Match an incoming error log to an existing Incident using fingerprint + TF-IDF cosine similarity."""
    normalized = normalize_log_text(error_type, message, stack_trace)
    fp = compute_fingerprint(service_name, normalized)

    same_service = [inc for inc in candidates if inc.service_name == service_name]
    if not same_service:
        return ClusterMatch(incident=None, similarity=0.0, normalized_text=normalized, fingerprint=fp)

    # 1. Exact normalized fingerprint fast path
    for inc in same_service:
        if inc.fingerprint == fp:
            return ClusterMatch(incident=inc, similarity=1.0, normalized_text=normalized, fingerprint=fp)

    # 2. TF-IDF cosine similarity across char+word n-grams for near-duplicate stack traces
    corpus = [inc.normalized_signature for inc in same_service] + [normalized]
    vectorizer = TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True)
    matrix = vectorizer.fit_transform(corpus)
    sims = cosine_similarity(matrix[-1], matrix[:-1]).flatten()

    best_idx = int(sims.argmax())
    best_score = float(sims[best_idx])

    if best_score >= threshold:
        return ClusterMatch(
            incident=same_service[best_idx],
            similarity=round(best_score, 4),
            normalized_text=normalized,
            fingerprint=fp,
        )

    return ClusterMatch(
        incident=None,
        similarity=round(best_score, 4),
        normalized_text=normalized,
        fingerprint=fp,
    )
