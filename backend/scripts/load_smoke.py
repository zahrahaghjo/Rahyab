"""Bounded, read-only load smoke test for a loopback RahYab API.

Credentials are read from LOAD_TEST_USERNAME and LOAD_TEST_PASSWORD. This
script deliberately sends only GET requests after login and caps its workload.
"""

from __future__ import annotations

import argparse
import asyncio
import ipaddress
import os
import statistics
import sys
import time
from urllib.parse import urlsplit

import httpx

DEFAULT_ORIGIN = "http://localhost:5173"
ENDPOINTS = ("/cases?page=1&page_size=20", "/found-items?page=1&page_size=20")


def _loopback_base_url(value: str) -> str:
    parsed = urlsplit(value)
    host = parsed.hostname
    if parsed.scheme != "http" or not host or parsed.username or parsed.password:
        raise argparse.ArgumentTypeError("Use a plain http URL without embedded credentials.")
    try:
        loopback = host.casefold() == "localhost" or ipaddress.ip_address(host).is_loopback
    except ValueError:
        loopback = False
    if not loopback:
        raise argparse.ArgumentTypeError("Load smoke tests are restricted to loopback hosts.")
    if parsed.query or parsed.fragment:
        raise argparse.ArgumentTypeError("The base URL must not contain a query or fragment.")
    return value.rstrip("/")


def _percentile(values: list[float], percentile: float) -> float:
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int((len(ordered) - 1) * percentile + 0.999999)))
    return ordered[index]


async def run(args: argparse.Namespace) -> int:
    username = os.getenv("LOAD_TEST_USERNAME")
    password = os.getenv("LOAD_TEST_PASSWORD")
    if not username or not password:
        print("Set LOAD_TEST_USERNAME and LOAD_TEST_PASSWORD for a local test account.", file=sys.stderr)
        return 2

    limits = httpx.Limits(
        max_connections=args.workers,
        max_keepalive_connections=args.workers,
    )
    async with httpx.AsyncClient(
        base_url=args.base_url,
        headers={"Origin": args.origin},
        timeout=args.timeout,
        limits=limits,
        trust_env=False,
    ) as client:
        login = await client.post("/auth/login", json={"username": username, "password": password})
        if login.status_code != 200:
            print(f"Login failed with HTTP {login.status_code}; no load requests sent.", file=sys.stderr)
            return 2

        semaphore = asyncio.Semaphore(args.workers)
        latencies: list[float] = []
        statuses: dict[int, int] = {}
        failures: list[str] = []
        started = time.perf_counter()

        async def request(index: int) -> None:
            endpoint = ENDPOINTS[index % len(ENDPOINTS)]
            async with semaphore:
                before = time.perf_counter()
                try:
                    response = await client.get(endpoint)
                    elapsed = (time.perf_counter() - before) * 1000
                    latencies.append(elapsed)
                    statuses[response.status_code] = statuses.get(response.status_code, 0) + 1
                    if not response.is_success:
                        failures.append(f"HTTP {response.status_code}")
                except httpx.HTTPError as error:
                    failures.append(type(error).__name__)

        await asyncio.gather(*(request(index) for index in range(args.requests)))
        duration = time.perf_counter() - started

    completed = len(latencies)
    print(f"requests={args.requests} completed={completed} failed={len(failures)}")
    print(f"workers={args.workers} duration_s={duration:.3f} requests_per_s={completed / duration:.2f}")
    print(f"status_codes={dict(sorted(statuses.items()))}")
    if latencies:
        print(
            "latency_ms="
            f"min:{min(latencies):.1f} "
            f"median:{statistics.median(latencies):.1f} "
            f"p95:{_percentile(latencies, 0.95):.1f} "
            f"max:{max(latencies):.1f}"
        )
    if failures:
        print(f"failure_types={dict((name, failures.count(name)) for name in sorted(set(failures)))}")
    return int(bool(failures) or completed != args.requests)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", type=_loopback_base_url, default="http://127.0.0.1:8000/api/v1")
    parser.add_argument("--origin", default=os.getenv("LOAD_TEST_ORIGIN", DEFAULT_ORIGIN))
    parser.add_argument("--requests", type=int, default=50)
    parser.add_argument("--workers", type=int, default=5)
    parser.add_argument("--timeout", type=float, default=10.0)
    args = parser.parse_args()
    if not 1 <= args.requests <= 500 or not 1 <= args.workers <= 20 or args.timeout <= 0:
        parser.error("requests must be 1–500, workers 1–20, and timeout positive")
    return asyncio.run(run(args))


if __name__ == "__main__":
    raise SystemExit(main())
