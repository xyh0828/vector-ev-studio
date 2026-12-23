"""Encode the PNG sequence rendered by presentation.py movie. No network calls."""
from pathlib import Path
import subprocess
import imageio_ffmpeg

BASE=Path(__file__).resolve().parents[2]
FFMPEG=Path(imageio_ffmpeg.get_ffmpeg_exe())
OUT=BASE/'05_Render/Animation/EV_Overview.mp4'

CHAPTERS=[
    (1,120,'双电机纯电轿车','轴距 2,950 mm   /   峰值 370 kW'),
    (121,228,'车身分解','外覆盖件 · 白车身与座舱 · 底盘'),
    (229,300,'五座座舱','左置方向盘 · 双屏仪表台'),
    (301,372,'双电驱底盘','前后电驱单元 · 中置电池包'),
    (373,444,'动力电池','12 个模组 · 每组 18 芯 · 共 216 芯'),
    (445,528,'电驱慢动作','两级 18 / 54 齿 · 总减速比 9∶1'),
    (529,624,'整车复原','车轮归位 · 车身合拢')
]

def labels():
    header='''[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
YCbCr Matrix: TV.709
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Base,Microsoft YaHei,36,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
'''
    events=[]
    for idx,(first,last,title,description) in enumerate(CHAPTERS,1):
        start=f'0:00:{(first-1)/24:05.2f}'
        stop=f'0:00:{last/24:05.2f}'
        def line(x,y,style,text):
            events.append(rf'Dialogue: 0,{start},{stop},Base,,0,0,0,,{{\pos({x},{y})\fad(200,210){style}}}{text}')
        line(48,42,r'\p1\1c&H25221A&\1a&H25&','m 0 0 l 480 0 480 114 0 114')
        line(48,42,r'\p1\1c&HA9DD52&','m 0 0 l 5 0 5 114 0 114')
        line(76,54,r'\fnSegoe UI\fs40\b1\1c&HC1F182&',f'{idx:02}')
        line(137,55,r'\fs39\b1',title)
        line(76,108,r'\fs28\1c&HF5EBDC&',description)
    (BASE/'work/body_labels.ass').write_text(header+'\n'.join(events)+'\n',encoding='utf-8-sig')

if __name__=='__main__':
    labels()
    for i in range(1,625):
        frame=BASE/f'work/body_frames/EV_{i:04d}.png'
        if not frame.is_file():
            raise FileNotFoundError(f'Missing image in render sequence: {frame}')
    subprocess.run([str(FFMPEG),'-hide_banner','-y','-framerate','24','-start_number','1',
        '-i','work/body_frames/EV_%04d.png','-frames:v','624','-vf',
        'scale=out_color_matrix=bt709,format=yuv420p,ass=work/body_labels.ass',
        '-c:v','libx264','-crf','15','-preset','medium','-colorspace','bt709','-color_primaries',
        'bt709','-color_trc','bt709','-movflags','+faststart',str(OUT)],cwd=BASE,check=True)
