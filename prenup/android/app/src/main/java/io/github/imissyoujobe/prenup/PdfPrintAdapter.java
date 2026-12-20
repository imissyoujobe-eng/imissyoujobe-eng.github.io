package io.github.imissyoujobe.prenup;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;

import java.io.FileOutputStream;
import java.io.IOException;

/** Hands a ready-made PDF to Android's print screen. */
class PdfPrintAdapter extends PrintDocumentAdapter {
    private final byte[] pdf;
    private final Runnable onDone;

    PdfPrintAdapter(byte[] pdf) { this(pdf, null); }
    PdfPrintAdapter(byte[] pdf, Runnable onDone) { this.pdf = pdf; this.onDone = onDone; }

    @Override
    public void onFinish() { if (onDone != null) onDone.run(); }

    @Override
    public void onLayout(PrintAttributes oldAttr, PrintAttributes newAttr, CancellationSignal cancel, LayoutResultCallback cb, Bundle extras) {
        if (cancel.isCanceled()) { cb.onLayoutCancelled(); return; }
        cb.onLayoutFinished(new PrintDocumentInfo.Builder("agreement.pdf")
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(), true);
    }

    @Override
    public void onWrite(PageRange[] pages, ParcelFileDescriptor dest, CancellationSignal cancel, WriteResultCallback cb) {
        try (FileOutputStream out = new FileOutputStream(dest.getFileDescriptor())) {
            out.write(pdf);
            cb.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
        } catch (IOException e) {
            cb.onWriteFailed(e.getMessage());
        }
    }
}
