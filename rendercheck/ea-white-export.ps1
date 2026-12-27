$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class NativeDiagram {
 static byte[] orig,gray,ink; static int w,h,stride;
 static bool Warm(int x,int y){int i=y*stride+3*x; return orig[i+2]>=235 && orig[i+2]-orig[i]>=12;}
 static Rectangle Bounds(int l,int t,int r,int b) {
  int left=r,right=l,top=b,bottom=t;
  for(int y=t;y<=b;y++) for(int x=l;x<=r;x++) if(ink[y*w+x]<205){left=Math.Min(x,left);right=Math.Max(x,right);top=Math.Min(y,top);bottom=Math.Max(y,bottom);}
  if(right<left)throw new Exception("Empty compartment at "+t);
  return Rectangle.FromLTRB(left-1,top-1,right+2,bottom+2);
 }
 static void Draw(Graphics g,Bitmap mono,Rectangle src,int x,int y,double scale){
  var dst=new Rectangle(x,y,(int)Math.Round(src.Width*scale),(int)Math.Round(src.Height*scale));g.DrawImage(mono,dst,src,GraphicsUnit.Pixel);
 }
 public static void Run(string path,string dir){
 Directory.CreateDirectory(dir);
 using(var bmp=new Bitmap(path)){
 w=bmp.Width;h=bmp.Height;var frame=new Rectangle(0,0,w,h);var fmt=PixelFormat.Format24bppRgb;
 var d=bmp.LockBits(frame,ImageLockMode.ReadOnly,fmt);stride=d.Stride;orig=new byte[stride*h];Marshal.Copy(d.Scan0,orig,0,orig.Length);bmp.UnlockBits(d);
 gray=new byte[w*h];ink=new byte[w*h];
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){int i=y*stride+x*3;int lum=(orig[i]*11+orig[i+1]*59+orig[i+2]*30)/100;gray[y*w+x]=(byte)Math.Max(0,Math.Min(255,(lum-85)*255/129));}
 var pixels=new byte[stride*h];
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){int p=y*w+x,v=gray[p];if(x>0)v=Math.Min(v,(gray[p]+3*gray[p-1])/4);ink[p]=(byte)v;int i=y*stride+3*x;pixels[i]=pixels[i+1]=pixels[i+2]=(byte)v;}
 using(var mono=new Bitmap(w,h,fmt)){
 d=mono.LockBits(frame,ImageLockMode.WriteOnly,fmt);Marshal.Copy(pixels,0,d.Scan0,pixels.Length);mono.UnlockBits(d);
 using(var output=mono.Clone(frame,fmt)){
 using(var g=Graphics.FromImage(output)){
 g.InterpolationMode=InterpolationMode.HighQualityBicubic;g.PixelOffsetMode=PixelOffsetMode.HighQuality;
 foreach(int center in new int[]{460,1560,2670}){
 var bands=new List<int[]>();int start=-1,last=-1;
 for(int y=0;y<=h;y++){bool active=y<h&&Warm(center+280,y);if(active){if(start<0)start=y;last=y;}if(start>=0&&(y-last>9||y==h)){if(last-start>100)bands.Add(new[]{start,last});start=-1;}}
 if(bands.Count!=7)throw new Exception("Found "+bands.Count+" rows");
 foreach(var band in bands){int top=band[0]-1,bottom=band[1]+1;
 int left=center,right=center;while(left>0&&gray[(top+8)*w+left]>195)left--;while(right<w-1&&gray[(top+8)*w+right]>195)right++;
 if(right-left<750||right-left>900)throw new Exception("Unexpected class width "+left+" "+right);
 var lines=new List<int>();for(int y=top+8;y<bottom-6;y++){int n=0;for(int x=left+6;x<right-6;x+=4)if(gray[y*w+x]<140)n++;if(n>(right-left)*0.19&&(lines.Count==0||y-lines[lines.Count-1]>5))lines.Add(y);}
 if(lines.Count!=2)throw new Exception("Compartment count "+lines.Count+" at "+top);
 Rectangle title=Bounds(left+5,top+4,right-5,lines[0]-3),attrs=Bounds(left+5,lines[0]+3,right-5,lines[1]-3),ops=Bounds(left+5,lines[1]+3,right-5,bottom-4);
 int avail=right-left-18,hh=50;
 double s=Math.Min(1.65,Math.Min((double)avail/Math.Max(attrs.Width,ops.Width),(double)(bottom-top-hh-24)/(attrs.Height+ops.Height)));
 double ts=Math.Min(1.75,Math.Min((double)(hh-8)/title.Height,(double)avail/title.Width));
 g.FillRectangle(Brushes.White,left+2,top+2,right-left-3,bottom-top-3);
 Draw(g,mono,title,(int)((left+right-title.Width*ts)/2),top+(int)((hh-title.Height*ts)/2),ts);
 int y1=top+hh;g.DrawLine(Pens.Black,left,y1,right,y1);Draw(g,mono,attrs,left+8,y1+5,s);
 int y2=y1+10+(int)Math.Ceiling(attrs.Height*s);g.DrawLine(Pens.Black,left,y2,right,y2);Draw(g,mono,ops,left+8,y2+5,s);
 Console.WriteLine("Box {0},{1}: content scale {2:F2}",left,top,s);
 }}}
 output.Save(Path.Combine(dir,"Toan-bo.png"),ImageFormat.Png);
 int[] cuts={0,1138,2320,h};for(int k=0;k<3;k++)using(var tile=output.Clone(new Rectangle(0,cuts[k],w,cuts[k+1]-cuts[k]),fmt))tile.Save(Path.Combine(dir,"0"+(k+1)+".png"),ImageFormat.Png);
 }}}}
}
'@
[NativeDiagram]::Run((Resolve-Path 'outputs/ClassDiagram-ne-duong-noi/EA-preview.png').Path,(Join-Path (Get-Location).Path 'outputs/EA-nen-trang'))
