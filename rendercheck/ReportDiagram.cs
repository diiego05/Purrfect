using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Text;

public class ReportDiagram {
 class Caption {public string Text; public PointF At; public RectangleF Rect;}
 class Box {public RectangleF R; public string Name; public List<string> Props=new List<string>(),Ops=new List<string>();}
 class Segment {public PointF A,B;}
 static List<Box> boxes=new List<Box>(); static List<Caption> labels=new List<Caption>();
 static List<Segment> seg=new List<Segment>(); static List<PointF[]> polys=new List<PointF[]>(),arcs=new List<PointF[]>();
 static int Int(byte[] r,int off){return BitConverter.ToInt32(r,off);}
 static PointF Pt(byte[] r,int off){return new PointF(Int(r,off),-Int(r,off+4));}
 static void Load(string input){
 byte[] all=File.ReadAllBytes(input); var records=new List<byte[]>(); for(int pos=0;pos<all.Length;){int size=Int(all,pos+4);var rec=new byte[size];Array.Copy(all,pos,rec,0,size);records.Add(rec);pos+=size;}
 int lastBox=records.FindLastIndex(r=>Int(r,0)==43);int connectors=records.FindIndex(lastBox,r=>Int(r,0)==95 && (Int(r,28)&0xffff)==4096);
 if(connectors<0)throw new Exception("Connector section missing");
 Box box=null;string sign="";PointF last=new PointF();
 for(int i=0;i<records.Count;i++){
 byte[] r=records[i];int t=Int(r,0);
 if(t==43){box=new Box();box.R=RectangleF.FromLTRB(Int(r,8),-Int(r,20),Int(r,16),-Int(r,12));boxes.Add(box);}
 if(t==84&&Int(r,44)>0){
 string value=Encoding.Unicode.GetString(r,Int(r,48),2*Int(r,44)).Trim();if(value.Length==0)continue;
 if(i>=connectors)labels.Add(new Caption{Text=value,At=Pt(r,36)});
 else if(box!=null){if(box.Name==null)box.Name=value;else if(value=="-"||value=="+")sign=value;else {if(sign=="")throw new Exception("Unclassified "+value);(sign=="-"?box.Props:box.Ops).Add(value);sign="";}}
 }
 if(i<connectors)continue;
 if(t==27)last=Pt(r,8);
 if(t==54){PointF next=Pt(r,8);seg.Add(new Segment{A=last,B=next});last=next;}
 if(t==55){
 var a=Pt(r,8);var b=Pt(r,16);var start=Pt(r,24);var end=Pt(r,32);arcs.Add(new[]{a,b,start,end});
 bool vertical=Math.Abs(start.Y-end.Y)>Math.Abs(start.X-end.X);
 float cx=(a.X+b.X)/2,cy=(a.Y+b.Y)/2;
 float rx=vertical?0:Math.Sign(end.X-start.X)*Math.Abs(b.X-a.X)/2;
 float ry=vertical?Math.Sign(end.Y-start.Y)*Math.Abs(b.Y-a.Y)/2:0;
 seg.Add(new Segment{A=last,B=new PointF(cx-rx,cy-ry)});last=new PointF(cx+rx,cy+ry);
 }
 if(t==86){int count=Int(r,24);var p=new PointF[count];for(int j=0;j<count;j++)p[j]=new PointF(BitConverter.ToInt16(r,28+4*j),-BitConverter.ToInt16(r,30+4*j));polys.Add(p);}
 }
 if(boxes.Count!=21||labels.Count!=83||seg.Count<100)throw new Exception("Unexpected export: "+boxes.Count+" classes, "+labels.Count+" labels, "+seg.Count+" segments");
 }
 static Font FontPx(float size,bool bold){return new Font("Calibri",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
 static StringFormat fmt=(StringFormat)StringFormat.GenericTypographic.Clone();
 static SizeF Measure(Graphics g,string text,Font font){return g.MeasureString(text,font,4096,fmt);}
 static float LabelSize=22;
 static bool Cross(RectangleF rect,Segment s){
 float dx=s.B.X-s.A.X,dy=s.B.Y-s.A.Y;float lo=0,hi=1;
 foreach(var pair in new[]{new[]{-dx,s.A.X-rect.Left},new[]{dx,rect.Right-s.A.X},new[]{-dy,s.A.Y-rect.Top},new[]{dy,rect.Bottom-s.A.Y}}){
 float p=pair[0],q=pair[1];if(p==0){if(q<0)return false;continue;}float t=q/p;if(p<0)lo=Math.Max(lo,t);else hi=Math.Min(hi,t);if(lo>hi)return false;
 }return true;}
 static void Place(Graphics g,Font font){
 var placed=new List<RectangleF>();
 foreach(Caption l in labels.OrderBy(q=>char.IsDigit(q.Text[0])?0:1)){
 SizeF size=Measure(g,l.Text,font);
 float width=size.Width+5,height=size.Height+2;
 // EA anchors each label at the top left in a ten-pixel font.
 PointF center=new PointF(l.At.X+size.Width*5/LabelSize,l.At.Y+5);
 double best=double.MaxValue;RectangleF chosen=RectangleF.Empty;
 for(int dy=-72;dy<=72;dy+=4)for(int dx=-100;dx<=100;dx+=4){
 double cost=dx*dx+dy*dy;if(cost>=best)continue;
 RectangleF r=new RectangleF(center.X+dx-width/2,center.Y+dy-height/2,width,height);
 if(new[]{954,1940}.Any(cut=>r.Top-3<=cut&&cut<=r.Bottom+3))continue;
 if(boxes.Any(b=>b.R.IntersectsWith(r))||placed.Any(a=>a.IntersectsWith(r)))continue;
 if(seg.Any(z=>Cross(r,z)))continue;
 if(polys.Any(poly=>RectangleF.FromLTRB(poly.Min(p=>p.X)-1,poly.Min(p=>p.Y)-1,poly.Max(p=>p.X)+1,poly.Max(p=>p.Y)+1).IntersectsWith(r)))continue;
 best=cost;chosen=r;
 }
 if(chosen.IsEmpty)throw new Exception("No space for "+l.Text);
 l.Rect=chosen;placed.Add(chosen);
 }}
 static void DrawBox(Graphics g,Box b,Pen border){
 RectangleF r=b.R;g.FillRectangle(Brushes.White,r);g.DrawRectangle(border,r.X,r.Y,r.Width,r.Height);
 float header=42;using(var title=FontPx(27,true)){
 SizeF ss=Measure(g,b.Name,title);g.DrawString(b.Name,title,Brushes.Black,r.X+(r.Width-ss.Width)/2,r.Y+(header-ss.Height)/2,fmt);}
 float y=r.Y+header;g.DrawLine(border,r.Left,y,r.Right,y);
 int count=b.Props.Count+b.Ops.Count;float size=25;
 while(size>12){using(var f=FontPx(size,false)){
 float width=b.Props.Concat(b.Ops).Max(t=>Measure(g,t,f).Width);
 if(width<r.Width-38 && count*(size*1.19f)+16<r.Height-header)break;}size-=0.25f;}
 using(var body=FontPx(size,false)){
 foreach(var group in new[]{b.Props,b.Ops}){y+=3;
 foreach(string line in group){g.DrawString(group==b.Props?"−":"+",body,Brushes.Black,r.X+6,y,fmt);
 g.DrawString(line,body,Brushes.Black,r.X+29,y,fmt);y+=size*1.19f;}
 if(group==b.Props){y+=4;g.DrawLine(border,r.Left,y,r.Right,y);}}
 }}
 static void Paint(Graphics g){
 g.Clear(Color.White);g.SmoothingMode=SmoothingMode.AntiAlias;g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
 using(var edge=new Pen(Color.FromArgb(42,42,42),2.9f))
 using(var border=new Pen(Color.FromArgb(65,65,65),1.1f))
 using(var font=FontPx(LabelSize,false)){
 edge.StartCap=LineCap.Round;edge.EndCap=LineCap.Round;
 g.DrawRectangle(border,104,21,2568,3142);
 g.DrawPolygon(border,new PointF[]{new PointF(104,21),new PointF(200,21),new PointF(200,27),new PointF(187,41),new PointF(104,41)});
 using(var f=FontPx(10,false))g.DrawString("class ClassDiagram",f,Brushes.Black,109,24,fmt);
 foreach(var s in seg)g.DrawLine(edge,s.A,s.B);
 foreach(var p in arcs){float left=Math.Min(p[0].X,p[1].X),top=Math.Min(p[0].Y,p[1].Y),w=Math.Abs(p[0].X-p[1].X),h=Math.Abs(p[0].Y-p[1].Y);if(w>0&&h>0){
 bool vert=Math.Abs(p[2].Y-p[3].Y)>Math.Abs(p[2].X-p[3].X);
 g.DrawArc(edge,left,top,w,h,vert?-90:180,180);}}
 foreach(var p in polys){g.FillPolygon(Brushes.Black,p);g.DrawPolygon(border,p);}
 foreach(var b in boxes)DrawBox(g,b,border);
 Place(g,font);foreach(var l in labels)g.DrawString(l.Text,font,Brushes.Black,l.Rect.Left+2.5f,l.Rect.Top+1,fmt);
 }}
 public static void Run(string input,string output){
 Load(input);Directory.CreateDirectory(output);float zoom=2;int width=5152,height=6300;using(var bmp=new Bitmap(width,height,PixelFormat.Format24bppRgb)){
 using(var g=Graphics.FromImage(bmp)){g.ScaleTransform(zoom,zoom);g.TranslateTransform(-100,-17);Paint(g);}
 bmp.Save(Path.Combine(output,"Toan-bo.png"),ImageFormat.Png);
 var cuts=new List<int>{0};foreach(int preferred in new[]{954,1940}){
 int y=Enumerable.Range(preferred-25,51).Where(v=>!labels.Any(l=>v>=l.Rect.Top-3&&v<=l.Rect.Bottom+3)&&!boxes.Any(b=>v>=b.R.Top&&v<=b.R.Bottom)).OrderBy(v=>Math.Abs(v-preferred)).First();cuts.Add((y-17)*2);}
 cuts.Add(height);for(int k=0;k<3;k++)using(var tile=bmp.Clone(new Rectangle(0,cuts[k],width,cuts[k+1]-cuts[k]),bmp.PixelFormat))tile.Save(Path.Combine(output,"0"+(k+1)+".png"),ImageFormat.Png);
 Console.WriteLine(boxes.Count+" classes, "+labels.Count+" labels; cuts "+string.Join(",",cuts));
 }}
}
