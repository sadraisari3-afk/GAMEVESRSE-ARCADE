package com.space.master

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.StatFs
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private val bg = Color.rgb(8,13,25)
    private val panel = Color.rgb(17,27,46)
    private val mint = Color.rgb(71,230,208)
    private val purple = Color.rgb(180,140,255)
    private val white = Color.rgb(240,246,255)
    private val muted = Color.rgb(148,166,190)
    private val trash = mutableListOf<Entry>()
    private var tab = 0
    private var mediaInfo = "هنوز اسکن نشده"
    private var pendingRestore: Entry? = null
    private lateinit var body: LinearLayout

    data class Entry(val id:String,val name:String,val mime:String,val size:Long,val date:Long)

    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = bg
        window.navigationBarColor = bg
        trash.addAll(loadTrash())
        render()
    }

    private fun render() {
        val root = LinearLayout(this).apply {
            orientation = 1
            setBackgroundColor(bg)
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        val head = LinearLayout(this).apply {
            orientation = 0
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18),dp(12),dp(18),dp(12))
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        head.addView(label("S",24f,bg,true,Gravity.CENTER).apply {
            background = shape(mint,18)
            setPadding(dp(14),dp(8),dp(14),dp(8))
        })
        val brand = LinearLayout(this).apply { orientation = 1; setPadding(dp(12),0,0,0) }
        brand.addView(label("SPACE MASTER",18f,white,true))
        brand.addView(label("SMART STORAGE  •  ANDROID",9f,muted,true))
        head.addView(brand,LinearLayout.LayoutParams(0,-2,1f))
        head.addView(label("V1.0",10f,mint,true).apply {
            background = shape(Color.rgb(17,52,60),30)
            setPadding(dp(10),dp(7),dp(10),dp(7))
        })
        root.addView(head)

        val scroll = ScrollView(this).apply { isFillViewport = true }
        body = LinearLayout(this).apply {
            orientation = 1
            setPadding(dp(18),dp(10),dp(18),dp(18))
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        scroll.addView(body)
        root.addView(scroll,LinearLayout.LayoutParams(-1,0,1f))

        val nav = LinearLayout(this).apply {
            orientation = 0
            gravity = Gravity.CENTER
            setPadding(dp(6),dp(7),dp(6),dp(7))
            setBackgroundColor(Color.rgb(12,20,35))
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        listOf("خانه","حافظه","سطل زباله","راهنما").forEachIndexed { index,title ->
            val item = LinearLayout(this).apply {
                orientation = 1
                gravity = Gravity.CENTER
                setPadding(dp(5),dp(4),dp(5),dp(4))
                background = if(tab==index) shape(Color.rgb(22,48,62),15) else null
                setOnClickListener { tab=index; render() }
            }
            item.addView(label(listOf("⌂","▤","↺","◇")[index],18f,if(tab==index) mint else muted,true,Gravity.CENTER))
            item.addView(label(title,10f,if(tab==index) white else muted,tab==index,Gravity.CENTER))
            nav.addView(item,LinearLayout.LayoutParams(0,-1,1f))
        }
        root.addView(nav,LinearLayout.LayoutParams(-1,dp(64)))
        setContentView(root)
        when(tab) { 0 -> home(); 1 -> storagePage(); 2 -> trashPage(); else -> recoveryPage() }
    }

    private fun home() {
        body.addView(label("حافظه‌ات را مرتب نگه دار.",20f,white,true))
        body.addView(label("وضعیت فضای ذخیره‌سازی دستگاه",12f,muted),space(5,14))
        val data = storage()
        val c = card()
        c.addView(label("فضای آزاد",12f,muted))
        c.addView(label(bytes(data.first),34f,white,true),space(5))
        c.addView(label("از "+bytes(data.second)+" فضای کل",12f,muted),space(2,14))
        val progress = ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal).apply {
            max=100; this.progress=data.third
            progressTintList=android.content.res.ColorStateList.valueOf(mint)
            progressBackgroundTintList=android.content.res.ColorStateList.valueOf(Color.rgb(42,57,78))
        }
        c.addView(progress,LinearLayout.LayoutParams(-1,dp(8)))
        c.addView(label((100-data.third).toString()+"% پر شده  •  "+data.third+"% آزاد",11f,mint,true),space(10))
        body.addView(c,space(0,14))
        body.addView(label("ابزارهای سریع",16f,white,true),space(0,9))
        body.addView(action("تحلیل پوشه‌ها","پیدا کردن فایل‌های حجیم در پوشهٔ انتخابی","⌕",mint){ chooseFolder() },space(0,9))
        body.addView(action("اسکن عکس‌ها و ویدئوها","نمایش تعداد و حجم رسانه‌های مجاز","▧",purple){ scanMedia() },space(0,9))
        body.addView(action("افزودن فایل به سطل زباله","نگهداری نسخهٔ امن و تلاش برای انتقال","↺",mint){ chooseFile() },space(0,9))
        body.addView(action("راهنمای بازیابی قفل صفحه","روش‌های رسمی؛ بدون دور زدن قفل","◇",purple){ tab=3; render() },space(0,9))
        body.addView(label("فایل‌هایی که برنامه‌های دیگر برای همیشه حذف کرده‌اند، از اینجا قابل بازیابی نیستند.",10f,muted),space(0,12))
    }

    private fun storagePage() {
        val d=storage()
        body.addView(label("تحلیل حافظه",22f,white,true))
        body.addView(label("بررسی دستگاه با اجازهٔ خودت",12f,muted),space(0,12))
        val c=card()
        c.addView(label("فضای آزاد: "+bytes(d.first),17f,mint,true))
        c.addView(label("فضای کل: "+bytes(d.second),12f,muted),space(4))
        c.addView(ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal).apply {
            max=100; progress=d.third; progressTintList=android.content.res.ColorStateList.valueOf(mint)
        },LinearLayout.LayoutParams(-1,dp(8)).apply { topMargin=dp(12) })
        body.addView(c,space(0,12))
        body.addView(action("اسکن عکس‌ها و ویدئوها",mediaInfo,"▧",mint){ scanMedia() },space(0,9))
        body.addView(action("فایل‌های بالای ۱۰۰ مگابایت","انتخاب پوشه برای بررسی","⌕",purple){ chooseFolder() },space(0,9))
        body.addView(action("مدیریت برنامه‌های نصب‌شده","بازکردن تنظیمات فضای برنامه‌ها","▦",mint){
            try { startActivity(Intent(Settings.ACTION_APPLICATION_SETTINGS)) } catch(_:Exception) {}
        },space(0,9))
    }

    private fun trashPage() {
        body.addView(label("سطل زباله",22f,white,true))
        body.addView(label("فقط فایل‌هایی که خودت از این برنامه فرستاده‌ای",11f,muted),space(0,7))
        body.addView(action("+ انتخاب فایل برای انتقال به سطل","نسخهٔ امن داخل فضای برنامه نگهداری می‌شود","↗",mint){ chooseFile() },space(0,12))
        val info=card()
        info.addView(label("محدودیت اندروید",12f,mint,true))
        info.addView(label("اندروید اجازه نمی‌دهد سطل خصوصی همهٔ برنامه‌های دیگر را بخوانیم. فایل‌هایی که قبلاً برای همیشه حذف شده‌اند اینجا ظاهر نمی‌شوند.",11f,muted),space(0,6))
        body.addView(info,space(0,12))
        if(trash.isEmpty()) {
            val empty=card()
            empty.gravity=Gravity.CENTER
            empty.addView(label("↺",38f,purple,true,Gravity.CENTER))
            empty.addView(label("سطل زباله خالی است",15f,white,true,Gravity.CENTER),space(0,7))
            body.addView(empty,space(0,8))
        } else trash.sortedByDescending { it.date }.forEach { e ->
            val c=card()
            c.addView(label(e.name,13f,white,true))
            c.addView(label(bytes(e.size)+"  •  "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(e.date)),10f,muted),space(0,5))
            val row=LinearLayout(this).apply { orientation=0; layoutDirection=View.LAYOUT_DIRECTION_RTL }
            row.addView(chip("بازیابی",mint){ restore(e) },LinearLayout.LayoutParams(0,dp(42),1f))
            row.addView(chip("حذف دائمی",Color.rgb(255,126,145)){ confirmDelete(e) },LinearLayout.LayoutParams(0,dp(42),1f).apply { marginStart=dp(8) })
            c.addView(row,space(0,10))
            body.addView(c,space(0,8))
        }
    }

    private fun recoveryPage() {
        body.addView(label("راهنمای بازیابی قفل گوشی",21f,white,true))
        body.addView(label("مسیرهای رسمی برای دستگاهی که مالک آن هستی",11f,muted),space(0,8))
        val warning=card(Color.rgb(40,31,47))
        warning.addView(label("بدون هک یا دور زدن قفل",13f,purple,true))
        warning.addView(label("این برنامه رمز صفحه را نمی‌شکند. برای بازیابی دسترسی از حساب مالک و پشتیبانی سازنده استفاده کن.",11f,white),space(0,6))
        body.addView(warning,space(0,12))
        body.addView(action("بازیابی حساب Google","برای حسابی که خودت مالک آن هستی","G",mint){ open("https://accounts.google.com/signin/recovery") },space(0,9))
        body.addView(action("پشتیبانی رسمی Xiaomi","راهنمای سازندهٔ گوشی","X",purple){ open("https://www.mi.com/global/support/") },space(0,9))
        val caution=card()
        caution.addView(label("بازنشانی کارخانه‌ای آخرین راه است",13f,white,true))
        caution.addView(label("ممکن است اطلاعات محلی پاک شود و بعد از آن حساب قبلی مالک لازم باشد. قبل از اقدام، راهنمای رسمی مدل گوشی را بخوان.",11f,muted),space(0,6))
        body.addView(caution,space(0,10))
    }

    private fun card(color:Int=panel)=LinearLayout(this).apply {
        orientation=1; setPadding(dp(16),dp(15),dp(16),dp(15))
        background=shape(color,19,Color.rgb(35,51,72)); layoutDirection=View.LAYOUT_DIRECTION_RTL
    }
    private fun label(s:String,size:Float,color:Int,bold:Boolean=false,gravity:Int=Gravity.START)=TextView(this).apply {
        text=s; textSize=size; setTextColor(color); this.gravity=gravity
        if(bold) typeface=Typeface.DEFAULT_BOLD
        setLineSpacing(dp(2).toFloat(),1f)
    }
    private fun action(title:String,sub:String,icon:String,tint:Int,run:()->Unit):View=LinearLayout(this).apply {
        orientation=0; gravity=Gravity.CENTER_VERTICAL; layoutDirection=View.LAYOUT_DIRECTION_RTL
        setPadding(dp(14),dp(13),dp(14),dp(13)); background=shape(panel,18,Color.rgb(35,51,72))
        setOnClickListener { run() }
        addView(label(icon,22f,tint,true,Gravity.CENTER).apply {
            background=shape(Color.rgb(27,42,60),13); setPadding(dp(12),dp(8),dp(12),dp(8))
        })
        val words=LinearLayout(this@MainActivity).apply {
            orientation=1; setPadding(dp(12),0,dp(5),0)
            addView(label(title,13f,white,true))
            addView(label(sub,10f,muted),space(4))
        }
        addView(words,LinearLayout.LayoutParams(0,-2,1f))
        addView(label("‹",24f,muted,true))
    }
    private fun chip(s:String,color:Int,run:()->Unit)=label(s,11f,bg,true,Gravity.CENTER).apply {
        background=shape(color,12); setOnClickListener { run() }
    }
    private fun shape(color:Int,radius:Int,stroke:Int?=null)=GradientDrawable().apply {
        setColor(color); cornerRadius=dp(radius).toFloat()
        if(stroke!=null) setStroke(dp(1),stroke)
    }
    private fun space(top:Int=0,bottom:Int=0)=LinearLayout.LayoutParams(-1,-2).apply {
        topMargin=dp(top); bottomMargin=dp(bottom)
    }
    private fun dp(v:Int)=(v*resources.displayMetrics.density).toInt()
    private fun storage():Triple<Long,Long,Int> = try {
        val s=StatFs(Environment.getDataDirectory().path)
        val total=s.blockCountLong*s.blockSizeLong
        val free=s.availableBlocksLong*s.blockSizeLong
        Triple(free,total,if(total>0) (free*100/total).toInt().coerceIn(0,100) else 0)
    } catch(_:Exception) { Triple(0L,0L,0) }
    private fun bytes(n:Long):String {
        if(n<1024) return n.toString()+" B"
        val units=arrayOf("KB","MB","GB","TB"); var v=n.toDouble(); var i=-1
        do { v/=1024.0; i++ } while(v>=1024 && i<3)
        return String.format(java.util.Locale.US,"%.1f %s",v,units[i])
    }

    private fun chooseFolder() {
        try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),11) }
        catch(_:Exception) { toast("انتخاب پوشه در دسترس نیست") }
    }
    private fun chooseFile() {
        try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE); type="*/*"
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        },12) } catch(_:Exception) { toast("انتخاب فایل در دسترس نیست") }
    }

    @Deprecated("Compatibility with document picker")
    override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?) {
        super.onActivityResult(requestCode,resultCode,data)
        if(resultCode!=RESULT_OK || data?.data==null) return
        val uri=data.data!!
        when(requestCode) {
            11 -> { try { contentResolver.takePersistableUriPermission(uri,data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch(_:Exception) {}; scanFolder(uri) }
            12 -> {
                val name=nameOf(uri) ?: "فایل انتخاب‌شده"
                AlertDialog.Builder(this).setTitle("افزودن به سطل")
                    .setMessage("یک نسخهٔ امن از «"+name+"» نگهداری می‌شود. سپس برنامه تلاش می‌کند نسخهٔ اصلی را حذف کند؛ اگر اجازه داده نشود، فایل اصلی باقی می‌ماند.")
                    .setNegativeButton("لغو",null).setPositiveButton("ادامه") { _,_ -> sendToTrash(uri) }.show()
            }
            13 -> pendingRestore?.let { restoreTo(it,uri) }
        }
    }
    private fun nameOf(uri:Uri):String?=try {
        contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use { if(it.moveToFirst()) it.getString(0) else null }
    } catch(_:Exception) { null }

    private fun sendToTrash(uri:Uri)=thread {
        try {
            val id=UUID.randomUUID().toString()
            val name=nameOf(uri) ?: "file"
            val mime=contentResolver.getType(uri) ?: "application/octet-stream"
            val directory=File(filesDir,"trash").apply { mkdirs() }
            val file=File(directory,id+".bin")
            contentResolver.openInputStream(uri).use { input ->
                if(input==null) error("فایل خوانده نشد")
                FileOutputStream(file).use { input.copyTo(it) }
            }
            val deleted=try { DocumentsContract.deleteDocument(contentResolver,uri) } catch(_:Exception) { false }
            val e=Entry(id,name,mime,file.length(),System.currentTimeMillis())
            runOnUiThread {
                trash.add(e); saveTrash(); tab=2; render()
                toast(if(deleted) "فایل به سطل منتقل شد" else "نسخهٔ امن ذخیره شد؛ حذف فایل اصلی مجاز نبود")
            }
        } catch(e:Exception) {
            runOnUiThread { toast("انتقال نشد: "+(e.message ?: "خطا")) }
        }
    }
    private fun restore(e:Entry) {
        pendingRestore=e
        try { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE); type=e.mime; putExtra(Intent.EXTRA_TITLE,e.name)
        },13) } catch(_:Exception) { toast("ذخیره‌سازی در دسترس نیست") }
    }
    private fun restoreTo(e:Entry,uri:Uri)=thread {
        try {
            val file=File(File(filesDir,"trash"),e.id+".bin")
            contentResolver.openOutputStream(uri,"w").use { out ->
                if(out==null) error("محل ذخیره قابل نوشتن نیست")
                file.inputStream().use { it.copyTo(out) }
            }
            file.delete()
            runOnUiThread {
                trash.removeAll { it.id==e.id }; saveTrash(); pendingRestore=null; tab=2; render(); toast("فایل بازیابی شد")
            }
        } catch(ex:Exception) {
            runOnUiThread { toast("بازیابی نشد: "+(ex.message ?: "خطا")) }
        }
    }
    private fun confirmDelete(e:Entry) {
        AlertDialog.Builder(this).setTitle("حذف دائمی؟").setMessage("نسخهٔ داخل سطل برای همیشه پاک می‌شود.")
            .setNegativeButton("لغو",null).setPositiveButton("حذف") { _,_ ->
                File(File(filesDir,"trash"),e.id+".bin").delete()
                trash.removeAll { it.id==e.id }; saveTrash(); render()
            }.show()
    }
    private fun loadTrash():List<Entry> {
        val result=mutableListOf<Entry>()
        try {
            val a=JSONArray(getSharedPreferences("space_master",0).getString("trash","[]"))
            for(i in 0 until a.length()) {
                val o=a.getJSONObject(i)
                val e=Entry(o.getString("id"),o.getString("name"),o.optString("mime","application/octet-stream"),o.optLong("size"),o.optLong("date"))
                if(File(File(filesDir,"trash"),e.id+".bin").exists()) result.add(e)
            }
        } catch(_:Exception) {}
        return result
    }
    private fun saveTrash() {
        val a=JSONArray()
        trash.forEach { e -> a.put(JSONObject().put("id",e.id).put("name",e.name).put("mime",e.mime).put("size",e.size).put("date",e.date)) }
        getSharedPreferences("space_master",0).edit().putString("trash",a.toString()).apply()
    }

    private fun scanFolder(uri:Uri)=thread {
        val found=mutableListOf<Pair<String,Long>>()
        try { DocumentFile.fromTreeUri(this,uri)?.let { walk(it,0,intArrayOf(0),found) } } catch(_:Exception) {}
        found.sortByDescending { it.second }
        val summary=found.take(16).joinToString("\n\n") { it.first+"\n"+bytes(it.second) }
        runOnUiThread {
            AlertDialog.Builder(this).setTitle("فایل‌های بزرگ‌تر از ۱۰۰ مگابایت")
                .setMessage((if(summary.isBlank()) "فایل بزرگی پیدا نشد یا دسترسی پوشه محدود بود." else summary)+"\n\nتعداد فایل‌های حجیم: "+found.size)
                .setPositiveButton("باشه",null).show()
        }
    }
    private fun walk(d:DocumentFile,depth:Int,count:IntArray,found:MutableList<Pair<String,Long>>) {
        if(depth>8 || count[0]>=2000) return
        if(d.isDirectory) d.listFiles().forEach { walk(it,depth+1,count,found) }
        else if(d.isFile) {
            count[0]++
            val size=d.length()
            if(size>=100L*1024*1024) found.add((d.name ?: "بدون نام") to size)
        }
    }

    private fun scanMedia() {
        val permissions=if(Build.VERSION.SDK_INT>=33)
            arrayOf(Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_VIDEO)
        else arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        val missing=permissions.filter { checkSelfPermission(it)!=PackageManager.PERMISSION_GRANTED }
        if(missing.isNotEmpty()) { requestPermissions(missing.toTypedArray(),21); return }
        toast("در حال اسکن رسانه‌ها…")
        thread {
            var images=0; var videos=0; var total=0L
            try {
                contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,arrayOf(MediaStore.MediaColumns.SIZE),null,null,null)?.use { c ->
                    images=c.count; val col=c.getColumnIndex(MediaStore.MediaColumns.SIZE)
                    while(c.moveToNext()) if(col>=0) total+=c.getLong(col).coerceAtLeast(0)
                }
            } catch(_:Exception) {}
            try {
                contentResolver.query(MediaStore.Video.Media.EXTERNAL_CONTENT_URI,arrayOf(MediaStore.MediaColumns.SIZE),null,null,null)?.use { c ->
                    videos=c.count; val col=c.getColumnIndex(MediaStore.MediaColumns.SIZE)
                    while(c.moveToNext()) if(col>=0) total+=c.getLong(col).coerceAtLeast(0)
                }
            } catch(_:Exception) {}
            runOnUiThread { mediaInfo="عکس: "+images+"  •  ویدئو: "+videos+"  •  "+bytes(total); render(); toast("اسکن تمام شد") }
        }
    }
    override fun onRequestPermissionsResult(code:Int,permissions:Array<out String>,results:IntArray) {
        super.onRequestPermissionsResult(code,permissions,results)
        if(code==21) {
            if(results.any { it==PackageManager.PERMISSION_GRANTED }) scanMedia()
            else toast("مجوز رسانه داده نشد")
        }
    }
    private fun open(url:String) {
        try { startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(url))) }
        catch(_:Exception) { toast("مرورگر در دسترس نیست") }
    }
    private fun toast(s:String)=Toast.makeText(this,s,Toast.LENGTH_LONG).show()
}
