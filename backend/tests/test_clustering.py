from app.models.incident import Incident
from app.services.clustering import find_matching_incident, normalize_log_text


def test_normalize_strips_dynamic_tokens():
    raw_trace = (
        'Traceback (most recent call last):\n'
        '  File "/app/payment.py", line 42, in charge\n'
        '    user_id=550e8400-e29b-41d4-a716-446655440000 ip=192.168.1.55 at 2026-12-30T10:15:30Z\n'
        'ZeroDivisionError: division by zero for order 99812'
    )
    norm = normalize_log_text("ZeroDivisionError", "division by zero for order 99812", raw_trace)
    assert "<uuid>" in norm
    assert "<ip>" in norm
    assert "<ts>" in norm
    assert "99812" not in norm


def test_clustering_groups_similar_crashes_into_one_incident():
    trace_1 = (
        'File "/app/services/discount.py", line 18, in calc_avg\n'
        "    return total / count\n"
        "ZeroDivisionError: division by zero for cart 101"
    )
    trace_2 = (
        'File "/app/services/discount.py", line 18, in calc_avg\n'
        "    return total / count\n"
        "ZeroDivisionError: division by zero for cart 999"
    )
    norm_1 = normalize_log_text("ZeroDivisionError", "division by zero for cart 101", trace_1)

    existing = Incident(
        id=1,
        service_name="checkout-api",
        environment="production",
        error_type="ZeroDivisionError",
        title="ZeroDivisionError: division by zero",
        normalized_signature=norm_1,
        fingerprint="abc",
        severity="high",
        status="open",
        occurrence_count=1,
    )

    match = find_matching_incident(
        service_name="checkout-api",
        error_type="ZeroDivisionError",
        message="division by zero for cart 999",
        stack_trace=trace_2,
        candidates=[existing],
        threshold=0.78,
    )
    assert match.incident is not None
    assert match.incident.id == 1
    assert match.similarity >= 0.78


def test_clustering_separates_different_errors():
    norm_1 = normalize_log_text("ZeroDivisionError", "division by zero", 'File "/app/a.py", line 10')
    existing = Incident(
        id=1,
        service_name="checkout-api",
        environment="production",
        error_type="ZeroDivisionError",
        title="ZeroDivisionError",
        normalized_signature=norm_1,
        fingerprint="abc",
        severity="high",
        status="open",
        occurrence_count=1,
    )

    match = find_matching_incident(
        service_name="checkout-api",
        error_type="TimeoutError",
        message="Redis connection timed out after 5000ms",
        stack_trace='File "/app/cache/redis_client.py", line 91, in get_key',
        candidates=[existing],
        threshold=0.78,
    )
    assert match.incident is None
