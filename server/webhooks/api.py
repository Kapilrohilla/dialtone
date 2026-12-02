"""Console API of Integrations → Webhooks: endpoints (the registry) and the delivery log.

Members may read endpoints (the secret only for owners and admins); changing them, sending tests and reading the
delivery log (which holds callers' numbers) need an owner or admin."""
import math
from datetime import timedelta

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from workspaces.permissions import CanManageTeam, IsMember, workspace_for

from . import dispatch
from .models import EVENTS, Delivery, Endpoint, new_secret

PAGE_SIZE = 25
MAX_ENDPOINTS = 20


class EndpointWriteSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=500, required=False)
    description = serializers.CharField(max_length=200, required=False, allow_blank=True)
    events = serializers.ListField(child=serializers.CharField(), required=False)
    is_active = serializers.BooleanField(required=False)

    def validate_url(self, value):
        value = value.strip()
        if not value.lower().startswith(("https://", "http://")):
            raise serializers.ValidationError("Use an https:// URL.")
        return value

    def validate_events(self, value):
        unknown = [e for e in value if e not in EVENTS]
        if unknown:
            raise serializers.ValidationError(f'"{unknown[0]}" isn\'t an event you can subscribe to.')
        picked = [e for e in EVENTS if e in value]
        if not picked:
            raise serializers.ValidationError("Choose at least one event.")
        return picked


def _who(user):
    return (user.get_full_name() or user.email or user.username) if user else None


def _stats(ws) -> dict[int, dict]:
    """{endpoint id: {"sent_24h", "delivered_24h"}} over finished deliveries of the last 24 hours."""
    since = timezone.now() - timedelta(hours=24)
    rows = (Delivery.objects.filter(workspace=ws, created_at__gte=since,
                                    status__in=[Delivery.DELIVERED, Delivery.FAILED])
            .values("endpoint_id")
            .annotate(sent=Count("id"), ok=Count("id", filter=Q(status=Delivery.DELIVERED))))
    return {r["endpoint_id"]: {"sent_24h": r["sent"], "delivered_24h": r["ok"]} for r in rows}


def _last(ep: Endpoint) -> dict | None:
    d = ep.deliveries.order_by("-created_at", "-id").first()
    if d is None:
        return None
    return {"id": d.id, "at": d.finished_at or d.created_at, "status": d.status, "response_status": d.response_status}


def endpoint_row(ep: Endpoint, stats: dict | None, can_manage: bool) -> dict:
    st = stats or {"sent_24h": 0, "delivered_24h": 0}
    sent = st["sent_24h"]
    return {
        "id": ep.id, "url": ep.url, "description": ep.description, "events": ep.events, "is_active": ep.is_active,
        "status": ep.status, "consecutive_failures": ep.consecutive_failures, "last_error": ep.last_error,
        "secret": ep.secret if can_manage else "",
        "last_delivery": _last(ep),
        "sent_24h": sent,
        "success_rate_24h": round(100 * st["delivered_24h"] / sent, 1) if sent else None,
        "created_at": ep.created_at, "created_by": _who(ep.created_by),
    }


def delivery_row(d: Delivery) -> dict:
    call = d.call
    return {
        "id": d.id, "event": d.event, "status": d.status, "endpoint": {"id": d.endpoint_id, "url": d.url},
        "call": {"room": call.room, "caller": call.caller} if call else None,
        "response_status": d.response_status, "attempts": len(d.attempts or []), "duration_ms": d.duration_ms,
        "created_at": d.created_at, "finished_at": d.finished_at, "resend_of": d.resend_of_id,
    }


def delivery_detail(d: Delivery) -> dict:
    return {
        **delivery_row(d),
        "attempt_log": d.attempts or [],
        "request": {
            "headers": {"Content-Type": "application/json", "User-Agent": "dialtone-webhooks", "X-Event": d.event,
                        "X-Delivery": str(d.id), "X-Signature": "sha256=…"},
            "body": d.payload,
        },
    }


class _Base(APIView):
    def can_manage(self) -> bool:
        return CanManageTeam().has_permission(self.request, self)

    def endpoint(self, pk) -> Endpoint:
        return get_object_or_404(Endpoint.objects.select_related("created_by"), pk=pk,
                                 workspace=workspace_for(self.request))


class _ReadMembers(_Base):
    def get_permissions(self):
        return [IsMember()] if self.request.method in ("GET", "HEAD", "OPTIONS") else [IsMember(), CanManageTeam()]


class _Managers(_Base):
    permission_classes = [IsMember, CanManageTeam]


class EndpointListView(_ReadMembers):
    def get(self, request):
        ws = workspace_for(request)
        stats = _stats(ws)
        manage = self.can_manage()
        eps = Endpoint.objects.filter(workspace=ws).select_related("created_by")
        return Response({"endpoints": [endpoint_row(e, stats.get(e.id), manage) for e in eps],
                         "events": [{"name": k, "description": v} for k, v in EVENTS.items()],
                         "can_manage": manage})

    def post(self, request):
        s = EndpointWriteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        v = s.validated_data
        ws = workspace_for(request)
        errors = {k: ["This field is required."] for k in ("url", "events") if k not in v}
        if errors:
            raise ValidationError(errors)
        if Endpoint.objects.filter(workspace=ws).count() >= MAX_ENDPOINTS:
            return Response({"detail": f"A workspace can have up to {MAX_ENDPOINTS} endpoints."},
                            status=status.HTTP_400_BAD_REQUEST)
        ep = Endpoint.objects.create(workspace=ws, url=v["url"], description=v.get("description", ""),
                                     events=v["events"], is_active=v.get("is_active", True), created_by=request.user)
        return Response(endpoint_row(ep, None, True), status=status.HTTP_201_CREATED)


class EndpointView(_ReadMembers):
    def get(self, request, pk):
        ep = self.endpoint(pk)
        return Response(endpoint_row(ep, _stats(ep.workspace).get(ep.id), self.can_manage()))

    def patch(self, request, pk):
        ep = self.endpoint(pk)
        s = EndpointWriteSerializer(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        for key, value in s.validated_data.items():
            setattr(ep, key, value)
        if s.validated_data.get("is_active") is True or "url" in s.validated_data:
            ep.consecutive_failures, ep.last_error = 0, ""  # a fresh start after a fix or a resume
        ep.save()
        return Response(endpoint_row(ep, _stats(ep.workspace).get(ep.id), True))

    def delete(self, request, pk):
        self.endpoint(pk).delete()  # its delivery log goes with it
        return Response(status=status.HTTP_204_NO_CONTENT)


class RotateSecretView(_Managers):
    def post(self, request, pk):
        ep = self.endpoint(pk)
        ep.secret = new_secret()
        ep.save(update_fields=["secret", "updated_at"])
        return Response(endpoint_row(ep, _stats(ep.workspace).get(ep.id), True))


class TestEventView(_Managers):
    def post(self, request, pk):
        d = dispatch.send_test(self.endpoint(pk))
        return Response(delivery_row(d), status=status.HTTP_202_ACCEPTED)


def _day(value: str, name: str):
    d = parse_date(value)
    if d is None:
        raise ValidationError({name: ["Use YYYY-MM-DD."]})
    return d


class DeliveryListView(_Managers):
    def get(self, request):
        p = request.query_params
        qs = Delivery.objects.filter(workspace=workspace_for(request)).select_related("call")
        if ep := p.get("endpoint", "").strip():
            if not ep.isdigit():
                raise ValidationError({"endpoint": ["Must be a number."]})
            qs = qs.filter(endpoint_id=int(ep))
        if event := p.get("event", "").strip():
            qs = qs.filter(event=event)
        if st := p.get("status", "").strip():
            if st not in dict(Delivery.STATUSES):
                raise ValidationError({"status": ["Choose pending, retrying, delivered or failed."]})
            qs = qs.filter(status=st)
        if q := p.get("q", "").strip():
            qs = qs.filter(Q(call__room__icontains=q) | Q(call__caller__contains=q))
        if p.get("from"):
            qs = qs.filter(created_at__date__gte=_day(p["from"], "from"))
        if p.get("to"):
            qs = qs.filter(created_at__date__lte=_day(p["to"], "to"))
        try:
            page = max(1, int(p.get("page", 1)))
        except ValueError:
            raise ValidationError({"page": ["Must be a number."]}) from None
        count = qs.count()
        offset = (page - 1) * PAGE_SIZE
        return Response({"results": [delivery_row(d) for d in qs[offset:offset + PAGE_SIZE]], "count": count,
                         "page": page, "pages": max(1, math.ceil(count / PAGE_SIZE))})


class DeliveryView(_Managers):
    def delivery(self, pk) -> Delivery:
        return get_object_or_404(Delivery.objects.select_related("call", "endpoint"), pk=pk,
                                 workspace=workspace_for(self.request))

    def get(self, request, pk):
        return Response(delivery_detail(self.delivery(pk)))


class ResendView(DeliveryView):
    def post(self, request, pk):
        d = dispatch.resend(self.delivery(pk))
        return Response(delivery_row(d), status=status.HTTP_202_ACCEPTED)
