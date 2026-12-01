from django.conf import settings
from rest_framework.response import Response
from rest_framework.views import APIView

from workspaces.permissions import CanManageTeam, workspace_for

from .catalog import MODELS, PROVIDER_KEYS, PROVIDER_LABELS, PURPOSES, default_for, key_set
from .resolve import choice_for, model_for


def _model(model_id: str) -> dict:
    model = MODELS.get(model_id)
    if model is None:  # a .env default that isn't in the catalog
        return {"id": model_id, "provider": "", "provider_label": "", "key_env": "", "available": True}
    return {"id": model.id, "provider": model.provider, "provider_label": PROVIDER_LABELS[model.provider],
            "key_env": model.key_env, "available": key_set(model.id)}


def payload(ws, can_manage: bool) -> dict:
    """Every purpose with its .env default, the workspace's choice (null = default), the model jobs use now and the
    models it may pick; plus which provider keys are set."""
    keys = [{"env": env, "provider": provider, "set": bool(getattr(settings, env, ""))}
            for provider, env in PROVIDER_KEYS.items()]
    purposes = [{
        "key": p.key, "label": p.label, "description": p.description, "group": p.group,
        "default": _model(default_for(p.key)), "selected": choice_for(ws, p.key), "effective": model_for(ws, p.key),
        "models": [_model(m) for m in p.models],
    } for p in PURPOSES.values()]
    return {"pipeline": settings.AGENT_PIPELINE, "can_manage": can_manage, "keys": keys, "purposes": purposes}


class AiModelsView(APIView):
    """GET: the AI models page. Changes go through PATCH /api/workspace {"ai_models": {...}} (owners and admins)."""

    def get(self, request):
        return Response(payload(workspace_for(request), CanManageTeam().has_permission(request, self)))
