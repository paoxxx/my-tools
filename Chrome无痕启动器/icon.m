#import <Cocoa/Cocoa.h>
#define P(x,y) NSMakePoint(x,y)
int main(){ @autoreleasepool {
  for(int i=16;i<=512;i*=2) for(int k=1;k<=2;k++){
    int d=i*k;
    NSBitmapImageRep *b=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:d pixelsHigh:d bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:b];
    CGContextScaleCTM(NSGraphicsContext.currentContext.CGContext,d/1024.,d/1024.);
    NSBezierPath *bg=[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(100,100,824,824) xRadius:188 yRadius:188];
    [NSGraphicsContext saveGraphicsState];
    NSShadow *s=[NSShadow new];s.shadowOffset=NSMakeSize(0,-d*.014);s.shadowBlurRadius=d*.021;s.shadowColor=[NSColor colorWithWhite:0 alpha:.38];[s set];
    [[NSColor blackColor]setFill];[bg fill];[NSGraphicsContext restoreGraphicsState];
    NSGradient *g=[[NSGradient alloc]initWithStartingColor:[NSColor colorWithSRGBRed:.12 green:.125 blue:.16 alpha:1] endingColor:[NSColor colorWithSRGBRed:.315 green:.33 blue:.38 alpha:1]];
    [g drawInBezierPath:bg angle:90];
    [[NSColor colorWithWhite:1 alpha:.22]setStroke];bg.lineWidth=4;[bg stroke];
    [[NSColor whiteColor] set];
    NSBezierPath *hat=[NSBezierPath bezierPath];
    [hat moveToPoint:P(314,576)];
    [hat lineToPoint:P(385,727)];[hat curveToPoint:P(434,749) controlPoint1:P(395,748) controlPoint2:P(410,756)];
    [hat lineToPoint:P(512,724)];[hat lineToPoint:P(590,749)];
    [hat curveToPoint:P(639,727) controlPoint1:P(614,756) controlPoint2:P(629,748)];
    [hat lineToPoint:P(710,576)];[hat closePath];[hat fill];
    NSBezierPath *brim=[NSBezierPath bezierPath];[brim moveToPoint:P(208,498)];[brim curveToPoint:P(816,498) controlPoint1:P(306,570) controlPoint2:P(718,570)];[brim closePath];[brim fill];
    CGFloat w=i==16?48:35;
    for(int x=369;x<700;x+=286){NSBezierPath *glass=[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(x-91,273,182,182)];glass.lineWidth=w;[glass stroke];}
    NSBezierPath *bridge=[NSBezierPath bezierPath];[bridge moveToPoint:P(460,361)];[bridge curveToPoint:P(564,361) controlPoint1:P(493,380) controlPoint2:P(531,380)];bridge.lineWidth=w;[bridge stroke];
    [NSGraphicsContext restoreGraphicsState];
    NSString *path=[NSString stringWithFormat:@"work/Private.iconset/icon_%dx%d%@.png",i,i,k==2?@"@2x":@""];
    [[b representationUsingType:NSBitmapImageFileTypePNG properties:@{}]writeToFile:path atomically:YES];
  }
}return 0;}
