// Local macOS renderer. One request per line, image bytes stay outside Electron IPC.
#import <Foundation/Foundation.h>
#import <PDFKit/PDFKit.h>
#import <ImageIO/ImageIO.h>
#import <sys/stat.h>
#import <locale.h>

// macOS ships libarchive without the public headers in some SDKs.
struct archive;
struct archive_entry;
extern struct archive *archive_read_new(void);
extern int archive_read_support_format_zip(struct archive *);
extern int archive_read_open_filename(struct archive *, const char *, size_t);
extern int archive_read_next_header(struct archive *, struct archive_entry **);
extern const char *archive_entry_pathname(struct archive_entry *);
extern mode_t archive_entry_filetype(struct archive_entry *);
extern ssize_t archive_read_data(struct archive *, void *, size_t);
extern int archive_read_free(struct archive *);

static NSDictionary *failure(NSString *message) { return @{@"error": message}; }

// Never extract using an entry's path. Ignore links, resource forks and non-PDF files.
static NSDictionary *unpack(NSString *source, NSString *folder) {
    struct archive *a = archive_read_new();
    archive_read_support_format_zip(a);
    NSMutableArray *files = [NSMutableArray array];
    long long total = 0;
    int status = archive_read_open_filename(a, source.fileSystemRepresentation, 65536);
    if (!status) {
        struct archive_entry *entry;
        int count = 0;
        while ((status = archive_read_next_header(a, &entry)) == 0) {
            if (++count > 20000) { status = -1; break; }
            if (archive_entry_filetype(entry) != S_IFREG) continue;
            const char *raw = archive_entry_pathname(entry);
            NSString *name = raw ? [NSString stringWithUTF8String:raw] : nil;
            if (![name.pathExtension.lowercaseString isEqual:@"pdf"] ||
                [name.pathComponents containsObject:@"__MACOSX"] || [name.lastPathComponent hasPrefix:@"."]) continue;
            if (files.count >= 500) { status = -1; break; }
            NSString *dest = [folder stringByAppendingPathComponent:[NSString stringWithFormat:@"%lu.pdf", files.count]];
            FILE *out = fopen(dest.fileSystemRepresentation, "wx");
            if (!out) { status = -2; break; }
            char buffer[65536];
            ssize_t n;
            while ((n = archive_read_data(a, buffer, sizeof(buffer))) > 0) {
                total += n;
                if (total > 2147483648LL) { status = -1; break; }
                if (fwrite(buffer, 1, n, out) != (size_t)n) { status = -2; break; }
            }
            if (fclose(out) || n < 0) status = -2;
            if (status) break;
            [files addObject:name.lastPathComponent.stringByDeletingPathExtension];
        }
    }
    archive_read_free(a);
    if (status == -1) return failure(@"资料包过大，请分批导入（最多 500 份 PDF、合计 2 GB）");
    if (status != 1) return failure(@"无法读取 ZIP，请先解压并导入文件夹");
    return @{@"names":files};
}

static PDFDocument *document;
static NSString *opened;
static NSDictionary *request(NSDictionary *q) {
    NSString *source = q[@"source"];
    if (q[@"unpack"]) return unpack(source, q[@"unpack"]);
    if (!q[@"output"] || ![opened isEqual:source]) {
        document = [[PDFDocument alloc] initWithURL:[NSURL fileURLWithPath:source]];
        opened = source;
    }
    if (document.isLocked) return failure(@"请先解除 PDF 密码");
    if (!document.pageCount) return failure(@"PDF 已损坏或没有页面");
    if (!q[@"output"]) {
        NSUInteger pages = document.pageCount;
        document = nil;
        opened = nil;
        return @{@"pages":@(pages)};
    }
    NSUInteger number = [q[@"page"] unsignedIntegerValue];
    if (!number || number > document.pageCount) return failure(@"页码无效");
    PDFPage *page = [document pageAtIndex:number - 1];
    CGRect box = [page boundsForBox:kPDFDisplayBoxCropBox];
    double w = box.size.width, h = box.size.height;
    if (page.rotation % 180) { double t = w; w = h; h = t; }
    if (!isfinite(w) || !isfinite(h) || w < 1 || h < 1) return failure(@"页面尺寸无效");
    double edge = MIN(4096, MAX(128, [q[@"size"] doubleValue]));
    double scale = edge / MAX(w, h);
    size_t width = MAX(1, round(w * scale)), height = MAX(1, round(h * scale));
    CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef ctx = CGBitmapContextCreate(NULL, width, height, 8, 0, color, (CGBitmapInfo)kCGImageAlphaNoneSkipLast);
    CGColorSpaceRelease(color);
    if (!ctx) return failure(@"内存不足");
    CGContextSetRGBFillColor(ctx, 1, 1, 1, 1);
    CGContextFillRect(ctx, CGRectMake(0, 0, width, height));
    CGContextScaleCTM(ctx, scale, scale);
    [page drawWithBox:kPDFDisplayBoxCropBox toContext:ctx];
    CGImageRef image = CGBitmapContextCreateImage(ctx);
    CGContextRelease(ctx);
    NSURL *target = [NSURL fileURLWithPath:q[@"output"]];
    CGImageDestinationRef dst = CGImageDestinationCreateWithURL((__bridge CFURLRef)target, CFSTR("public.jpeg"), 1, NULL);
    BOOL ok = NO;
    if (image && dst) {
        NSDictionary *options = @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality: edge <= 512 ? @0.80 : @0.93};
        CGImageDestinationAddImage(dst, image, (__bridge CFDictionaryRef)options);
        ok = CGImageDestinationFinalize(dst);
    }
    if (dst) CFRelease(dst);
    if (image) CGImageRelease(image);
    return ok ? @{} : failure(@"无法生成预览");
}

int main(void) {
    setlocale(LC_CTYPE, "en_US.UTF-8");
    char *line = NULL;
    size_t len = 0;
    while (getline(&line, &len, stdin) > 0) @autoreleasepool {
        NSDictionary *result;
        @try {
            NSData *data = [NSData dataWithBytes:line length:strlen(line)];
            result = request([NSJSONSerialization JSONObjectWithData:data options:0 error:NULL]);
        } @catch (NSException *e) {
            result = failure(@"无法读取该页面");
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:result options:0 error:NULL];
        fwrite(json.bytes, 1, json.length, stdout);
        putchar('\n');
        fflush(stdout);
    }
    free(line);
    return 0;
}
