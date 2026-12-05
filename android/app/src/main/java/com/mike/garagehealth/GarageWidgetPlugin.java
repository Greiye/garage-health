package com.mike.garagehealth;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge from the web app to the home screen widget. The app sends a small
 * JSON summary (vehicle, next service due, warnings) whenever its data
 * changes; it is saved in SharedPreferences and every widget is redrawn.
 */
@CapacitorPlugin(name = "GarageWidget")
public class GarageWidgetPlugin extends Plugin {
    static final String PREFS = "garage_widget";
    static final String KEY = "data";

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json is required");
            return;
        }
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY, json).apply();
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, GarageWidgetProvider.class));
        for (int id : ids) GarageWidgetProvider.draw(ctx, mgr, id);
        JSObject ret = new JSObject();
        ret.put("widgets", ids.length);
        call.resolve(ret);
    }
}
