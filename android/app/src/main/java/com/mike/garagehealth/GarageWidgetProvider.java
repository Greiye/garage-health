package com.mike.garagehealth;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Home screen widget: vehicle, next service due and active warnings.
 * Data comes from GarageWidgetPlugin (written by the app); tapping opens the app.
 */
public class GarageWidgetProvider extends AppWidgetProvider {
    private static final int[] WARN_IDS = { R.id.w_warn1, R.id.w_warn2, R.id.w_warn3 };

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) draw(ctx, mgr, id);
    }

    static int levelColor(String level) {
        if ("red".equals(level)) return Color.parseColor("#EF4444");
        if ("orange".equals(level)) return Color.parseColor("#F97316");
        if ("yellow".equals(level)) return Color.parseColor("#EAB308");
        if ("green".equals(level)) return Color.parseColor("#22C55E");
        return Color.parseColor("#94A3B8");
    }

    static void draw(Context ctx, AppWidgetManager mgr, int id) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_garage);
        String json = ctx.getSharedPreferences(GarageWidgetPlugin.PREFS, Context.MODE_PRIVATE).getString(GarageWidgetPlugin.KEY, null);
        try {
            if (json == null) throw new Exception("no data");
            JSONObject d = new JSONObject(json);
            v.setTextViewText(R.id.w_title, d.optString("vehicle", "Garage Health"));
            v.setTextViewText(R.id.w_odo, d.optString("odometer", ""));
            JSONObject next = d.optJSONObject("next");
            if (next != null) {
                v.setTextViewText(R.id.w_next_label, d.optBoolean("storage") ? "IN STORAGE" : "NEXT DUE");
                v.setTextViewText(R.id.w_next, next.optString("name", ""));
                v.setTextViewText(R.id.w_next_when, next.optString("when", ""));
                v.setTextColor(R.id.w_next_when, levelColor(next.optString("level", "")));
            } else {
                v.setTextViewText(R.id.w_next_label, "NEXT DUE");
                v.setTextViewText(R.id.w_next, "Nothing scheduled");
                v.setTextViewText(R.id.w_next_when, "");
            }
            JSONArray warns = d.optJSONArray("warnings");
            int n = warns == null ? 0 : warns.length();
            v.setTextViewText(R.id.w_warn_label, n == 0 ? "NO ACTIVE WARNINGS" : "WARNINGS (" + d.optInt("warningCount", n) + ")");
            for (int i = 0; i < WARN_IDS.length; i++) {
                if (i < n) {
                    JSONObject w = warns.getJSONObject(i);
                    v.setViewVisibility(WARN_IDS[i], View.VISIBLE);
                    v.setTextViewText(WARN_IDS[i], "● " + w.optString("text", ""));
                    v.setTextColor(WARN_IDS[i], levelColor(w.optString("level", "")));
                } else {
                    v.setViewVisibility(WARN_IDS[i], View.GONE);
                }
            }
            v.setTextViewText(R.id.w_updated, d.optString("updated", ""));
        } catch (Exception e) {
            v.setTextViewText(R.id.w_title, "Garage Health");
            v.setTextViewText(R.id.w_odo, "");
            v.setTextViewText(R.id.w_next_label, "");
            v.setTextViewText(R.id.w_next, "Open the app once to load your car");
            v.setTextViewText(R.id.w_next_when, "");
            v.setTextViewText(R.id.w_warn_label, "");
            for (int wid : WARN_IDS) v.setViewVisibility(wid, View.GONE);
            v.setTextViewText(R.id.w_updated, "");
        }
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, 0, open, flags));
        mgr.updateAppWidget(id, v);
    }
}
