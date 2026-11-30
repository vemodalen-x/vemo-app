'use client';
import {Component,type ReactNode} from 'react';

export class CopilotBoundary extends Component<{children:ReactNode;fallback?:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(this.state.failed)return this.props.fallback??<p className="copilot-status" role="status">摄影助手暂不可用，可以继续拍照和调色。</p>;
    return this.props.children;
  }
}
