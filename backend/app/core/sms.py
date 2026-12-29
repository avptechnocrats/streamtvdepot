import logging
from urllib.parse import quote

import httpx
from redis.asyncio import Redis


def _exclude_sms_urls(record: logging.LogRecord) -> bool:
    message = record.getMessage()
    return "control.msg91.com/api/v5/otp" not in message and "verify.twilio.com/v2/Services/" not in message


logging.getLogger("httpx").addFilter(_exclude_sms_urls)


async def send_sms_otp(credentials: tuple[str, str, str, str], phone: str, otp: str | None = None, *, cancel_previous: bool = True) -> None:
    provider, account_sid, token, service_sid = credentials
    async with httpx.AsyncClient(timeout=10) as http:
        if provider == "msg91":
            params = {"template_id": service_sid, "mobile": phone.lstrip("+"), "otp_expiry": "10", "otp_length": "6", "realTimeResponse": "1"}
            if otp:
                params["otp"] = otp
            response = await http.post("https://control.msg91.com/api/v5/otp", headers={"authkey": token}, params=params, json={})
            response.raise_for_status()
            body = response.json()
            if not isinstance(body, dict) or body.get("type") != "success":
                raise ValueError("MSG91 rejected the OTP request")
        elif provider == "twilio":
            if otp and cancel_previous:
                previous = await http.post(
                    f"https://verify.twilio.com/v2/Services/{service_sid}/Verifications/{quote(phone, safe='')}",
                    auth=(account_sid, token), data={"Status": "canceled"},
                )
                if previous.status_code != 404:
                    previous.raise_for_status()
            data = {"To": phone, "Channel": "sms"}
            if otp:
                data["CustomCode"] = otp
            response = await http.post(
                f"https://verify.twilio.com/v2/Services/{service_sid}/Verifications",
                auth=(account_sid, token), data=data,
            )
            response.raise_for_status()
        else:
            raise ValueError("Unsupported SMS provider")


async def phone_rate_limit(cache: Redis, key: str, limit: int, seconds: int) -> bool:
    count = await cache.eval(
        "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n",
        1, key, seconds,
    )
    return int(count) <= limit