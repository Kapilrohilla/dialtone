from django.contrib import admin

from .models import CallAttempt, OutboundTrunk


@admin.register(OutboundTrunk)
class OutboundTrunkAdmin(admin.ModelAdmin):
    list_display = ("phone_number", "workspace", "address", "transport", "max_channels", "number_series")
    exclude = ("auth_password",)


@admin.register(CallAttempt)
class CallAttemptAdmin(admin.ModelAdmin):
    list_display = ("id", "phone", "agent", "status", "sip_status_code", "created_at")
    list_filter = ("status",)
    search_fields = ("phone",)
