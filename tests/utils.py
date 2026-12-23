"""Useful functions for testing."""


def register_user(
    client, email="test@donee.com", username="testuser", password="12345678"
):
    """Register user in tests db."""

    proof = registration_token(client, email)
    return client.post(
        "/auth/register",
        json={
            "email": email,
            "registration_token": proof,
            "username": username,
            "password": password,
            "terms_accepted": True,
            "terms_version": "2026-10-26",
            "acceptable_use_version": "2026-10-26",
        },
    )


def login_user(client, email="test@donee.com", password="12345678"):
    """Login user registered in tests db."""

    return client.post("/auth/login", json={"email": email, "password": password})


def registration_token(client, email):
    sent = client.post("/auth/registration-code", json={"email": email})
    assert sent.status_code == 200, sent.text
    verified = client.post(
        "/auth/verify-registration-code",
        json={
            "email": email,
            "challenge_id": sent.json()["challenge_id"],
            "code": "654321",
        },
    )
    assert verified.status_code == 200, verified.text
    return verified.json()["registration_token"]
