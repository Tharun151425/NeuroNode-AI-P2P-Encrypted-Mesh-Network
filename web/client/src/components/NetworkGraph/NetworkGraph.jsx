import React, { useRef, useEffect, useState } from 'react';
import * as d3 from 'd3';
import { useAnomaly } from '../../hooks/useAnomaly';
import { useDevices } from '../../hooks/useDevices';
import { getNetworkEdges } from '../../services/api';
import { Brain, Shield, AlertTriangle, Wifi, Zap } from 'lucide-react';
import './NetworkGraph.css';

export const NetworkGraph = () => {
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const { devices, onlineDevices } = useDevices();
  const { scores, mlOnline, detectionMode, quarantineAlerts } = useAnomaly();
  const [selectedNode, setSelectedNode] = useState(null);
  const [communicationEdges, setCommunicationEdges] = useState([]);

  // Fetch real communication edges
  useEffect(() => {
    const fetchEdges = async () => {
      try {
        const edges = await getNetworkEdges();
        setCommunicationEdges(edges);
      } catch (err) {
        console.error('Failed to fetch network edges:', err);
      }
    };
    fetchEdges();
    const interval = setInterval(fetchEdges, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;

    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Clear previous
    d3.select(svgRef.current).selectAll('*').remove();

    const svg = d3.select(svgRef.current)
      .attr('width', width)
      .attr('height', height);

    // Background gradient
    const defs = svg.append('defs');
    
    // Glow filter
    const filter = defs.append('filter').attr('id', 'glow');
    filter.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur');
    const merge = filter.append('feMerge');
    merge.append('feMergeNode').attr('in', 'coloredBlur');
    merge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Pulse filter for quarantined nodes
    const pulseFilter = defs.append('filter').attr('id', 'pulseGlow');
    pulseFilter.append('feGaussianBlur').attr('stdDeviation', '8').attr('result', 'coloredBlur');
    const pulseMerge = pulseFilter.append('feMerge');
    pulseMerge.append('feMergeNode').attr('in', 'coloredBlur');
    pulseMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Build nodes from devices
    const allDevices = Array.isArray(devices) ? devices : [];
    const nodes = allDevices.map(d => {
      const score = scores.find(s => s.ip === d.ip);
      const isQuarantined = quarantineAlerts.some(a => a.ip === d.ip);
      const isOnline = d.status === 'online' || d.connected;
      
      return {
        id: d.ip,
        name: d.displayName || d.hostname || d.ip,
        ip: d.ip,
        isSelf: d.isSelf,
        isServer: d.isServer || false,
        isOnline,
        isQuarantined,
        anomalyScore: score ? score.score : 0,
        anomalyType: score ? score.type : null
      };
    });

    if (nodes.length === 0) return;

    // Build edges from ACTUAL communication data (messages + file transfers)
    // Instead of a fully connected mesh, only draw edges where real communication occurred
    const nodeIps = new Set(nodes.map(n => n.id));
    const links = communicationEdges
      .filter(e => nodeIps.has(e.source) && nodeIps.has(e.target))
      .map(e => ({
        source: e.source,
        target: e.target,
        value: e.weight || 1,
        edgeType: e.type || 'communication' // 'hub' for server↔client, 'communication' for client↔client
      }));
    const maxWeight = Math.max(1, ...links.map(l => l.value));

    // Force simulation
    const simulation = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id(d => d.id).distance(120))
      .force('charge', d3.forceManyBody().strength(-300))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide().radius(40));

    // Draw links — style hub edges differently from communication edges
    const link = svg.append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('class', d => `graph-link ${d.edgeType === 'hub' ? 'hub-link' : 'comm-link'}`)
      .attr('stroke-width', d => d.edgeType === 'hub' ? 1.5 : 1 + (d.value / maxWeight) * 3)
      .attr('stroke', d => d.edgeType === 'hub' ? 'rgba(0,240,255,0.25)' : 'rgba(0,240,255,0.5)')
      .attr('stroke-dasharray', d => d.edgeType === 'hub' ? '6,4' : 'none');

    // Animated particles along links
    const particles = svg.append('g')
      .selectAll('circle')
      .data(links)
      .join('circle')
      .attr('r', 2)
      .attr('fill', '#00F0FF')
      .attr('opacity', 0.6);

    // Draw nodes
    const node = svg.append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('class', 'graph-node')
      .call(d3.drag()
        .on('start', (event, d) => {
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x; d.fy = d.y;
        })
        .on('drag', (event, d) => {
          d.fx = event.x; d.fy = event.y;
        })
        .on('end', (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null; d.fy = null;
        }))
      .on('click', (event, d) => {
        setSelectedNode(d);
      });

    // Node outer ring (glow)
    node.append('circle')
      .attr('r', d => d.isServer ? 28 : 24)
      .attr('fill', 'none')
      .attr('stroke', d => getNodeColor(d))
      .attr('stroke-width', 2)
      .attr('opacity', 0.4)
      .attr('filter', d => d.isQuarantined ? 'url(#pulseGlow)' : 'url(#glow)');

    // Node shape - pentagon for server, circle for others
    node.each(function(d) {
      const el = d3.select(this);
      if (d.isServer) {
        // Pentagon shape for server
        const size = 22;
        const points = Array.from({length: 6}, (_, i) => {
          const angle = (i * 60 - 90) * Math.PI / 180;
          return `${Math.cos(angle) * size},${Math.sin(angle) * size}`;
        }).join(' ');
        el.append('polygon')
          .attr('points', points)
          .attr('fill', getNodeColor(d))
          .attr('fill-opacity', 0.2)
          .attr('stroke', getNodeColor(d))
          .attr('stroke-width', 2.5);
      } else {
        el.append('circle')
          .attr('r', 18)
          .attr('fill', getNodeColor(d))
          .attr('fill-opacity', 0.15)
          .attr('stroke', getNodeColor(d))
          .attr('stroke-width', 2);
      }
    });

    // Node icon (text)
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-size', '14px')
      .text(d => d.isServer ? '⬡' : d.isQuarantined ? '⚠' : d.isSelf ? '◉' : '●')
      .attr('fill', d => getNodeColor(d));

    // Node label
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '36px')
      .attr('font-size', '11px')
      .attr('font-family', 'var(--font-mono)')
      .attr('fill', 'var(--text-muted)')
      .text(d => {
        const label = d.isServer ? `🖥 ${d.name}` : d.name;
        return label.length > 16 ? label.slice(0, 14) + '…' : label;
      });

    // Animation tick
    let particleOffset = 0;
    simulation.on('tick', () => {
      link
        .attr('x1', d => d.source.x)
        .attr('y1', d => d.source.y)
        .attr('x2', d => d.target.x)
        .attr('y2', d => d.target.y);

      node.attr('transform', d => `translate(${d.x},${d.y})`);

      // Animate particles
      particleOffset = (particleOffset + 0.005) % 1;
      particles
        .attr('cx', d => d.source.x + (d.target.x - d.source.x) * ((particleOffset * 3) % 1))
        .attr('cy', d => d.source.y + (d.target.y - d.source.y) * ((particleOffset * 3) % 1));
    });

    return () => simulation.stop();
  }, [devices, scores, quarantineAlerts, communicationEdges]);

  function getNodeColor(d) {
    if (d.isQuarantined) return '#ef4444';
    if (d.anomalyScore > 0.7) return '#f59e0b';
    if (d.isSelf) return '#00F0FF';
    if (!d.isOnline) return '#64748B';
    return '#22c55e';
  }

  return (
    <div className="network-graph-container" ref={containerRef}>
      {/* Status Bar */}
      <div className="graph-status-bar glass-panel">
        <div className="status-item">
          <Brain size={14} />
          <span>AI: {mlOnline ? '🧠 Neural Network' : '📏 Rule-Based'}</span>
          <span className={`status-dot-small ${mlOnline ? 'online' : 'offline'}`} />
        </div>
        <div className="status-item">
          <Shield size={14} />
          <span>Detection: {mlOnline ? 'ST-GNN Active' : detectionMode}</span>
        </div>
        <div className="status-item">
          <Wifi size={14} />
          <span>Nodes: {onlineDevices.length} online</span>
        </div>
        {scores.length > 0 && (
          <div className="status-item">
            <Zap size={14} />
            <span>Scores: {scores.filter(s => s.score > 0.3).length} monitored</span>
          </div>
        )}
      </div>

      <svg ref={svgRef} className="network-svg" />

      {/* Selected Node Info Panel */}
      {selectedNode && (
        <div className="node-info-panel glass-panel">
          <button className="close-btn" onClick={() => setSelectedNode(null)}>×</button>
          <h4>{selectedNode.name}</h4>
          <div className="info-row">
            <span className="label">IP</span>
            <span className="value text-mono">{selectedNode.ip}</span>
          </div>
          <div className="info-row">
            <span className="label">Status</span>
            <span className={`value ${selectedNode.isQuarantined ? 'text-danger' : selectedNode.isOnline ? 'text-success' : 'text-muted'}`}>
              {selectedNode.isQuarantined ? '🔒 Quarantined' : selectedNode.isOnline ? '● Online' : '○ Offline'}
            </span>
          </div>
          <div className="info-row">
            <span className="label">Anomaly Score</span>
            <div className="score-bar-container">
              <div 
                className="score-bar" 
                style={{ 
                  width: `${selectedNode.anomalyScore * 100}%`,
                  background: selectedNode.anomalyScore > 0.7 ? '#ef4444' : 
                              selectedNode.anomalyScore > 0.3 ? '#f59e0b' : '#22c55e'
                }} 
              />
              <span className="score-text">{(selectedNode.anomalyScore * 100).toFixed(1)}%</span>
            </div>
          </div>
          {selectedNode.anomalyType && (
            <div className="info-row">
              <span className="label">Threat Type</span>
              <span className="value threat-badge">{selectedNode.anomalyType}</span>
            </div>
          )}
        </div>
      )}

      {/* Quarantine Alerts */}
      {quarantineAlerts.map((alert, i) => (
        <div key={i} className="quarantine-alert-banner">
          <AlertTriangle size={16} />
          <span>🚨 Node <strong>{alert.ip}</strong> quarantined — {alert.type || 'anomaly detected'} (score: {(alert.score * 100).toFixed(0)}%)</span>
        </div>
      ))}

      {/* Legend */}
      <div className="graph-legend glass-panel">
        <div className="legend-item"><span className="legend-dot" style={{background: '#00F0FF'}} />You (⬡ = Server)</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#22c55e'}} />Normal</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#f59e0b'}} />Suspicious</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#ef4444'}} />Quarantined</div>
      </div>
    </div>
  );
};
